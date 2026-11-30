//! Noyau DUNIA BI (Tauri 2).
//!
//! Au démarrage, le noyau lance le moteur Python local en processus enfant
//! (`python -m dunia_engine.server`), lit la ligne `ENGINE_READY {json}` sur sa
//! sortie standard, puis partage l'URL et le jeton d'accès avec le frontend
//! via la commande `get_engine_info`. Le moteur est arrêté proprement avec
//! l'application.

use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{Emitter, Manager, State};

#[derive(Clone, Serialize)]
struct EngineInfo {
    url: String,
    token: Option<String>,
}

struct EngineState {
    child: Mutex<Option<Child>>,
    info: EngineInfo,
}

/// Candidats à l'exécutable Python du moteur (dev local Windows/Linux/macOS).
fn python_candidates(project_root: &PathBuf) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(custom) = std::env::var("DUNIA_PYTHON") {
        candidates.push(PathBuf::from(custom));
    }
    candidates.push(project_root.join(".venv").join("Scripts").join("python.exe"));
    candidates.push(project_root.join(".venv").join("bin").join("python"));
    candidates.push(project_root.join(".venv").join("bin").join("python3"));
    candidates.push(PathBuf::from("python"));
    candidates.push(PathBuf::from("python3"));
    candidates
}

/// Démarre le moteur et attend la ligne ENGINE_READY (timeout 30 s).
fn spawn_engine(project_root: &PathBuf) -> Result<EngineState, String> {
    let mut last_error = String::new();
    for python in python_candidates(project_root) {
        let mut command = Command::new(&python);
        command
            .args(["-m", "dunia_engine.server", "--port", "0"])
            .current_dir(project_root)
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .env("DUNIA_PYTHONUNBUFFERED", "1");

        let mut child = match command.spawn() {
            Ok(child) => child,
            Err(err) => {
                last_error = format!("{python:?} : {err}");
                continue;
            }
        };

        let stdout = child.stdout.take().ok_or("sortie standard indisponible")?;
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();
        for _ in 0..300 {
            line.clear();
            match reader.read_line(&mut line) {
                Ok(0) => break,
                Ok(_) => {}
                Err(err) => {
                    last_error = format!("lecture du moteur : {err}");
                    break;
                }
            }
            if let Some(payload) = line.trim().strip_prefix("ENGINE_READY ") {
                let parsed: serde_json::Value =
                    serde_json::from_str(payload).map_err(|e| format!("JSON ENGINE_READY : {e}"))?;
                let info = EngineInfo {
                    url: parsed["url"].as_str().unwrap_or_default().to_string(),
                    token: parsed["token"].as_str().map(str::to_string),
                };
                // Le lecteur est libéré sans fermer le pipe : le moteur garde
                // sa sortie standard ouverte (peu de sorties en mode warning).
                std::mem::forget(reader);
                return Ok(EngineState {
                    child: Mutex::new(Some(child)),
                    info,
                });
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        let _ = child.kill();
        last_error = "le moteur n'a pas publié ENGINE_READY".to_string();
    }
    Err(format!(
        "Impossible de démarrer le moteur Python ({last_error}). \
         Installez les dépendances : python-engine/ puis pip install -e python-engine"
    ))
}

#[tauri::command]
fn get_engine_info(state: State<'_, EngineState>) -> EngineInfo {
    state.info.clone()
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let project_root = std::env::current_dir().map_err(|e| e.to_string())?;
            match spawn_engine(&project_root) {
                Ok(engine) => {
                    let info = engine.info.clone();
                    app.manage(engine);
                    let _ = app.handle().emit("engine-ready", info);
                }
                Err(err) => {
                    eprintln!("[dunia] {err}");
                    // L'application démarre quand même : l'interface affichera
                    // l'état « hors ligne ».
                    app.manage(EngineState {
                        child: Mutex::new(None),
                        info: EngineInfo {
                            url: String::new(),
                            token: None,
                        },
                    });
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_engine_info])
        .build(tauri::generate_context!())
        .expect("échec de l'initialisation de Tauri")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(state) = app.try_state::<EngineState>() {
                    if let Ok(mut guard) = state.child.lock() {
                        if let Some(child) = guard.as_mut() {
                            let _ = child.kill();
                        }
                    }
                }
            }
        });
}

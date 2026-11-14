//! Noyau DUNIA BI (Tauri 2).
//!
//! Au démarrage, le noyau lance le moteur Python local en processus enfant
//! (`python -m dunia_engine.server`), lit la ligne `ENGINE_READY {json}` sur sa
//! sortie standard, puis partage l'URL et le jeton d'accès avec le frontend
//! via la commande `get_engine_info`. Le moteur est arrêté proprement avec
//! l'application.

use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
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

/// Sidecar empaqueté (build PyInstaller), livré à côté de l'exécutable de
/// l'application par `bundle.externalBin`.
fn sidecar_path() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    let name = if cfg!(windows) {
        "dunia-engine.exe"
    } else {
        "dunia-engine"
    };
    Some(dir.join(name))
}

/// Ordre de résolution : sidecar empaqueté d'abord (application installée),
/// puis interpréteur du dépôt (développement). Le booléen distingue les deux
/// modes de lancement (binaire autonome vs `-m dunia_engine.server`).
fn engine_candidates(project_root: &PathBuf) -> Vec<(PathBuf, bool)> {
    let mut candidates: Vec<(PathBuf, bool)> = Vec::new();
    if cfg!(debug_assertions) {
        // En développement le dépôt prime : un sidecar construit plus tôt ne
        // doit pas masquer les fichiers Python en cours d'édition.
        for python in python_candidates(project_root) {
            candidates.push((python, false));
        }
        if let Some(sidecar) = sidecar_path() {
            candidates.push((sidecar, true));
        }
    } else {
        // Application installée : le binaire empaqueté est la référence.
        if let Some(sidecar) = sidecar_path() {
            candidates.push((sidecar, true));
        }
        for python in python_candidates(project_root) {
            candidates.push((python, false));
        }
    }
    candidates
}

/// Racine du projet : dossier qui contient `python-engine/`.
///
/// `tauri dev` peut lancer l'application avec un répertoire courant qui n'est
/// pas la racine (par exemple `src-tauri/`) : `.venv` et `python-engine`
/// étaient alors résolus au mauvais endroit et le moteur ne démarrait pas,
/// sans message exploitable. On cherche depuis le cwd *et* depuis l'emplacement
/// de compilation du crate, en remontant d'un dossier à chaque fois.
fn find_project_root() -> PathBuf {
    let has_engine = |dir: &Path| {
        dir.join("python-engine")
            .join("dunia_engine")
            .join("server")
            .join("__main__.py")
            .exists()
    };

    let mut starts: Vec<PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        starts.push(cwd);
    }
    // Dossier du crate au moment de la compilation (= src-tauri/).
    if let Some(parent) = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent() {
        starts.push(parent.to_path_buf());
    }

    for start in &starts {
        let mut dir = Some(start.as_path());
        while let Some(current) = dir {
            if has_engine(current) {
                return current.to_path_buf();
            }
            dir = current.parent();
        }
    }
    starts
        .into_iter()
        .next()
        .unwrap_or_else(|| PathBuf::from("."))
}

/// Démarre le moteur et attend la ligne ENGINE_READY (timeout 30 s).
fn spawn_engine(project_root: &PathBuf) -> Result<EngineState, String> {
    let mut last_error = String::new();
    let mut attempts: Vec<String> = Vec::new();

    // Le module doit être importable même sans `pip install -e python-engine` :
    // on ajoute python-engine/ au PYTHONPATH du processus enfant.
    let mut python_paths = vec![project_root.join("python-engine")];
    if let Ok(existing) = std::env::var("PYTHONPATH") {
        python_paths.extend(std::env::split_paths(&existing));
    }
    let pythonpath = std::env::join_paths(&python_paths).ok();

    for (python, bundled) in engine_candidates(project_root) {
        let mut command = Command::new(&python);
        if bundled {
            // Binaire autonome : le module est déjà embarqué.
            command.args(["--port", "0"]);
        } else {
            command.args(["-m", "dunia_engine.server", "--port", "0"]);
        }
        command
            .current_dir(project_root)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if !bundled {
            if let Some(pythonpath) = pythonpath.as_ref() {
                command.env("PYTHONPATH", pythonpath);
            }
        }

        let mut child = match command.spawn() {
            Ok(child) => child,
            Err(err) => {
                last_error = format!("{python:?} : {err}");
                attempts.push(last_error.clone());
                continue;
            }
        };

        let stdout = child.stdout.take().ok_or("sortie standard indisponible")?;
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();
        let mut stdout_tail: Vec<String> = Vec::new();
        for _ in 0..300 {
            line.clear();
            match reader.read_line(&mut line) {
                Ok(0) => break,
                Ok(_) => {}
                Err(err) => {
                    attempts.push(format!("lecture du moteur : {err}"));
                    break;
                }
            }
            let trimmed = line.trim();
            if !trimmed.is_empty() && !trimmed.starts_with("ENGINE_READY ") {
                stdout_tail.push(trimmed.to_string());
                if stdout_tail.len() > 5 {
                    stdout_tail.remove(0);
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
        // On capture la dernière sortie d'erreur Python : sans elle, un
        // import cassé se résume à « ENGINE_READY absent ».
        let mut stderr_text = String::new();
        if let Some(mut err) = child.stderr.take() {
            let _ = err.read_to_string(&mut stderr_text);
        }
        let _ = child.wait();
        let detail: String = stderr_text
            .trim()
            .lines()
            .filter(|l| !l.trim().is_empty())
            .rev()
            .take(3)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join(" | ");
        // Sans stderr, on retient ce que le moteur a écrit sur stdout :
        // « aucune sortie » masquait la vraie cause du blocage.
        let detail = if detail.is_empty() {
            stdout_tail.join(" | ")
        } else {
            detail
        };
        let shown = if detail.is_empty() {
            "aucune sortie".to_string()
        } else {
            detail.clone()
        };
        attempts.push(format!("{python:?} : {shown}"));
        last_error = if detail.is_empty() {
            "le moteur n'a pas publié ENGINE_READY".to_string()
        } else {
            detail
        };
    }
    let cwd = std::env::current_dir().unwrap_or_default();
    Err(format!(
        "Impossible de démarrer le moteur Python ({last_error}). \
         racine={} cwd={} tentatives=[{}] . \
         Application empaquetée : reconstruisez le sidecar (npm run engine:pack) ; \
         dépôt : pip install -e python-engine",
        project_root.display(),
        cwd.display(),
        attempts.join(" ; ")
    ))
}

#[tauri::command]
fn get_engine_info(state: State<'_, EngineState>) -> EngineInfo {
    state.info.clone()
}

/// Applique le logo du bundle à la fenêtre principale (barre des tâches).
///
/// Windows reprend normalement l'icône de l'exécutable, mais l'icône de
/// fenêtre n'est pas forcément celle du binaire (thèmes, bureaux virtuels,
/// Linux) : on la fixe explicitement dès que l'application est prête.
fn apply_window_icon(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let Some(icon) = app.default_window_icon().cloned() else {
        eprintln!("[dunia] aucun logo dans le bundle : icône de fenêtre inchangée");
        return;
    };
    if let Err(err) = window.set_icon(icon) {
        eprintln!("[dunia] icône de fenêtre refusée par le système : {err}");
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let project_root = find_project_root();
            eprintln!("[dunia] racine projet : {}", project_root.display());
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
        .run(|app, event| match event {
            tauri::RunEvent::Ready => apply_window_icon(app),
            tauri::RunEvent::Exit => {
                if let Some(state) = app.try_state::<EngineState>() {
                    if let Ok(mut guard) = state.child.lock() {
                        if let Some(child) = guard.as_mut() {
                            let _ = child.kill();
                        }
                    }
                }
            }
            _ => {}
        });
}

//! `store.json` の `engines` キーに置く外部 USI エンジンの登録の読み書き。
//!
//! 読み込めない値を空の一覧とみなして書き戻すと、利用者の登録と設定値が
//! すべて消える。値が無いときだけ空とし、読み込めないときは Err を返して
//! ストアに触れない。

use serde_json::Value;
use tauri::Runtime;
use tauri_plugin_store::Store;

use crate::command_error::{CommandError, ErrorCode};
use crate::usi_engine::EngineRegistration;

const ENGINES_KEY: &str = "engines";

fn options_key(registration_id: &str) -> String {
    format!("engine-options:{registration_id}")
}

/// 登録の読み書きに使うストアの操作。テストではメモリ上の実装に差し替える。
pub trait EngineStore {
    fn get(&self, key: &str) -> Option<Value>;
    fn set(&self, key: &str, value: Value);
    fn delete(&self, key: &str);
    fn save(&self) -> Result<(), String>;
}

impl<R: Runtime> EngineStore for Store<R> {
    fn get(&self, key: &str) -> Option<Value> {
        Store::get(self, key)
    }

    fn set(&self, key: &str, value: Value) {
        Store::set(self, key, value);
    }

    fn delete(&self, key: &str) {
        Store::delete(self, key);
    }

    fn save(&self) -> Result<(), String> {
        Store::save(self).map_err(|e| format!("store save error: {e}"))
    }
}

pub fn load_registrations(
    store: &impl EngineStore,
) -> Result<Vec<EngineRegistration>, CommandError> {
    match store.get(ENGINES_KEY) {
        None => Ok(Vec::new()),
        Some(value) => serde_json::from_value(value).map_err(|e| {
            CommandError::coded_with(
                ErrorCode::EngineListUnreadable,
                "Engine registrations are unreadable",
                e.to_string(),
            )
        }),
    }
}

pub fn find_registration(
    store: &impl EngineStore,
    registration_id: &str,
) -> Result<Option<EngineRegistration>, CommandError> {
    Ok(load_registrations(store)?
        .into_iter()
        .find(|r| r.id == registration_id))
}

fn write_registrations(
    store: &impl EngineStore,
    registrations: &[EngineRegistration],
) -> Result<(), String> {
    let value = serde_json::to_value(registrations).map_err(|e| format!("serialize error: {e}"))?;
    store.set(ENGINES_KEY, value);
    Ok(())
}

pub fn upsert_registration(
    store: &impl EngineStore,
    registration: EngineRegistration,
) -> Result<(), CommandError> {
    let mut registrations = load_registrations(store)?;
    if let Some(existing) = registrations.iter_mut().find(|r| r.id == registration.id) {
        *existing = registration;
    } else {
        registrations.push(registration);
    }
    write_registrations(store, &registrations)?;
    Ok(store.save()?)
}

pub fn delete_registration(
    store: &impl EngineStore,
    registration_id: &str,
) -> Result<(), CommandError> {
    let mut registrations = load_registrations(store)?;
    registrations.retain(|r| r.id != registration_id);
    write_registrations(store, &registrations)?;
    store.delete(&options_key(registration_id));
    Ok(store.save()?)
}

#[cfg(test)]
mod tests {
    use std::cell::{Cell, RefCell};
    use std::collections::HashMap;

    use serde_json::json;

    use super::*;

    #[derive(Default)]
    struct MemoryStore {
        entries: RefCell<HashMap<String, Value>>,
        saves: Cell<usize>,
    }

    impl MemoryStore {
        fn with(entries: &[(&str, Value)]) -> Self {
            let store = Self::default();
            for (key, value) in entries {
                store
                    .entries
                    .borrow_mut()
                    .insert((*key).to_string(), value.clone());
            }
            store
        }

        fn snapshot(&self) -> HashMap<String, Value> {
            self.entries.borrow().clone()
        }
    }

    impl EngineStore for MemoryStore {
        fn get(&self, key: &str) -> Option<Value> {
            self.entries.borrow().get(key).cloned()
        }

        fn set(&self, key: &str, value: Value) {
            self.entries.borrow_mut().insert(key.to_string(), value);
        }

        fn delete(&self, key: &str) {
            self.entries.borrow_mut().remove(key);
        }

        fn save(&self) -> Result<(), String> {
            self.saves.set(self.saves.get() + 1);
            Ok(())
        }
    }

    fn registration(id: &str) -> EngineRegistration {
        serde_json::from_value(json!({
            "id": id,
            "path": format!("C:/engines/{id}.exe"),
            "displayName": id,
            "author": "author",
            "options": [{ "type": "spin", "name": "Threads", "default": 1, "min": 1, "max": 512 }],
        }))
        .unwrap()
    }

    fn unreadable_store() -> MemoryStore {
        MemoryStore::with(&[
            ("engines", json!([{ "id": "a", "displayName": 3 }])),
            (
                "engine-options:a",
                json!([{ "name": "Threads", "value": 4 }]),
            ),
        ])
    }

    #[test]
    fn missing_engines_is_empty() {
        let store = MemoryStore::default();
        assert!(load_registrations(&store).unwrap().is_empty());
    }

    #[test]
    fn unreadable_engines_is_an_error() {
        assert!(load_registrations(&unreadable_store()).is_err());
        assert!(find_registration(&unreadable_store(), "a").is_err());
    }

    #[test]
    fn upsert_leaves_unreadable_store_untouched() {
        let store = unreadable_store();
        let before = store.snapshot();

        assert!(upsert_registration(&store, registration("b")).is_err());
        assert_eq!(store.snapshot(), before);
        assert_eq!(store.saves.get(), 0);
    }

    #[test]
    fn delete_leaves_unreadable_store_untouched() {
        let store = unreadable_store();
        let before = store.snapshot();

        assert!(delete_registration(&store, "a").is_err());
        assert_eq!(store.snapshot(), before);
        assert_eq!(store.saves.get(), 0);
    }

    #[test]
    fn registration_without_author_and_options_is_readable() {
        let store = MemoryStore::with(&[(
            "engines",
            json!([{ "id": "a", "path": "C:/engines/a.exe", "displayName": "A" }]),
        )]);

        let registrations = load_registrations(&store).unwrap();
        assert_eq!(registrations.len(), 1);
        assert_eq!(registrations[0].author, "");
        assert!(registrations[0].options.is_empty());
    }

    #[test]
    fn upsert_replaces_same_id_and_appends_new_id() {
        let store = MemoryStore::default();
        upsert_registration(&store, registration("a")).unwrap();
        upsert_registration(&store, registration("b")).unwrap();

        let mut updated = registration("a");
        updated.display_name = "A2".to_string();
        upsert_registration(&store, updated).unwrap();

        let registrations = load_registrations(&store).unwrap();
        let names: Vec<_> = registrations
            .iter()
            .map(|r| r.display_name.as_str())
            .collect();
        assert_eq!(names, ["A2", "b"]);
        assert_eq!(store.saves.get(), 3);
    }

    #[test]
    fn delete_removes_registration_and_its_options() {
        let store = MemoryStore::default();
        upsert_registration(&store, registration("a")).unwrap();
        upsert_registration(&store, registration("b")).unwrap();
        store.set("engine-options:a", json!([]));

        delete_registration(&store, "a").unwrap();

        let ids: Vec<_> = load_registrations(&store)
            .unwrap()
            .into_iter()
            .map(|r| r.id)
            .collect();
        assert_eq!(ids, ["b"]);
        assert!(store.get("engine-options:a").is_none());
    }
}

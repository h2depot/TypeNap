use super::*;
use crate::file_ops::{
    content_path,
    json_document::{object::ObjectDocument, storage},
};
use std::{fs, path::PathBuf};
use uuid::Uuid;

struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let root = std::env::temp_dir().join(format!("typenap-flow-test-{}", Uuid::new_v4()));
        fs::create_dir_all(root.join("TypeNap_Library/Story")).unwrap();
        Self(root)
    }
    fn library(&self) -> PathBuf {
        self.0.join("TypeNap_Library")
    }
    fn record(&self) -> ContentsInfo {
        content_path::list(&self.library(), "Story")
            .unwrap()
            .into_iter()
            .find(|info| info.content_type == ContentType::FlowViews)
            .unwrap()
    }
    fn bytes(&self) -> Vec<u8> {
        fs::read(content_path::resolve(&self.library(), &self.record()).unwrap()).unwrap()
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        assert_eq!(self.0.parent(), Some(std::env::temp_dir().as_path()));
        fs::remove_dir_all(&self.0).unwrap();
    }
}
fn views() -> Value {
    json!([
        {"id":"graph","type":"graph","name":"GraphMap","document":{"schemaVersion":1,"nodes":[
            {"id":"a","type":"memo","position":{"x":12,"y":34},"selected":true,"measured":{"width":340},"data":{"name":"Memo","content":"<p>Draft</p>","theme":"dark","memoWidth":340}},
            {"id":"b","type":"memo","position":{"x":50,"y":60},"data":{"name":"Other"}}
        ],"edges":[{"id":"e","source":"a","target":"b","selected":true,"data":{"label":"Link","theme":"dark"}}]}},
        {"id":"tabular","type":"tabular","name":"Tabular","document":{"schemaVersion":2,"data":{"headingWidth":224,"columns":[{"id":"c","title":"Column","width":400}],"rows":[{"id":"r","kind":"note","name":"Note","summary":"","height":200}],"cells":{"r":{"c":{"text":"Line1\nLine2"}}}}}}
    ])
}

#[test]
fn navigation_is_atomic_preserved_for_legacy_clients_and_validated_before_writes() {
    let f = Fixture::new();
    let navigation = json!([
        {"id":"folder","kind":"folder","parentId":null,"name":"Drafts","emoji":"🐑"},
        {"id":"graph-link","kind":"view","parentId":"folder","viewId":"graph"}
    ]);
    save_workspace_at(&f.library(), "Story", 0, views(), Some(navigation.clone()))
        .map_err(|error| serde_json::to_value(error).unwrap()).unwrap();
    let first = load_at(&f.library(), "Story").unwrap().unwrap();
    assert_eq!(first["navigation"], navigation);
    save_at(&f.library(), "Story", 1, views())
        .map_err(|error| serde_json::to_value(error).unwrap()).unwrap();
    assert_eq!(load_at(&f.library(), "Story").unwrap().unwrap()["navigation"], navigation);
    let original = f.bytes();
    let mut invalid = navigation.clone(); invalid[0]["parentId"] = "folder".into();
    assert!(save_workspace_at(&f.library(), "Story", 2, views(), Some(invalid)).is_err());
    assert_eq!(f.bytes(), original);
    let history = backup_manager::get_backup_history_at(&f.library(), &f.0.join("Backup/Alive"), &f.record()).unwrap();
    assert_eq!(serde_json::from_str::<Value>(&history.last().unwrap().content).unwrap()["navigation"], navigation);
}

#[test]
fn catalog_and_both_documents_round_trip_with_history_and_no_ui_state() {
    let f = Fixture::new();
    assert!(load_at(&f.library(), "Story").unwrap().is_none());
    assert_eq!(
        save_at(&f.library(), "Story", 0, views())
            .map_err(|e| serde_json::to_value(e).unwrap())
            .unwrap()
            .revision,
        1
    );
    let first = load_at(&f.library(), "Story").unwrap().unwrap();
    assert!(first["views"][0]["document"]["nodes"][0]
        .get("selected")
        .is_none());
    assert!(first["views"][0]["document"]["nodes"][0]["data"]
        .get("theme")
        .is_none());
    assert_eq!(
        first["views"][1]["document"]["data"]["columns"][0]["width"],
        400
    );
    let mut next = first["views"].clone();
    next.as_array_mut().unwrap().reverse();
    next[0]["name"] = "Revised table".into();
    next[0]["document"]["data"]["cells"]["r"]["c"]["text"] = "Live edit".into();
    assert!(save_at(&f.library(), "Story", 1, next.clone()).is_ok());
    let loaded = load_at(&f.library(), "Story").unwrap().unwrap();
    assert_eq!(loaded["views"], next);
    assert_eq!(loaded["revision"], 2);
    let history =
        backup_manager::get_backup_history_at(&f.library(), &f.0.join("Backup/Alive"), &f.record())
            .unwrap();
    assert_eq!(history.len(), 2);
    assert_eq!(
        serde_json::from_str::<Value>(&history[1].content).unwrap(),
        loaded
    );
    let metadata: Value =
        serde_json::from_slice(&fs::read(f.library().join("Story/story_metadata.json")).unwrap())
            .unwrap();
    assert_eq!(metadata["contents"], json!([]));
    assert!(save_at(&f.library(), "Story", 2, json!([])).is_ok());
    assert_eq!(
        load_at(&f.library(), "Story").unwrap().unwrap()["views"],
        json!([])
    );
}

#[test]
fn stale_revisions_corruption_and_deleted_stories_cannot_be_overwritten() {
    let f = Fixture::new();
    assert!(save_at(&f.library(), "Story", 0, views()).is_ok());
    let original = f.bytes();
    assert!(save_at(&f.library(), "Story", 0, json!([])).is_err());
    assert_eq!(f.bytes(), original);
    let path = content_path::resolve(&f.library(), &f.record()).unwrap();
    fs::write(&path, "broken").unwrap();
    assert!(load_at(&f.library(), "Story").is_err());
    assert!(save_at(&f.library(), "Story", 1, views()).is_err());
    assert_eq!(fs::read(path).unwrap(), b"broken");
    assert!(save_at(&f.library(), "Missing", 0, views()).is_err());
    assert!(!f.library().join("Missing").exists());
}

#[test]
fn malformed_graphs_tables_versions_and_catalogs_leave_the_original_untouched() {
    let f = Fixture::new();
    assert!(save_at(&f.library(), "Story", 0, views()).is_ok());
    let original = f.bytes();
    let paths = [
        ("/0/document/edges/0/target", json!("missing")),
        ("/0/document/nodes/1/id", json!("a")),
        ("/0/document/nodes/0/position/x", json!(null)),
        ("/0/document/schemaVersion", json!(99)),
        ("/1/document/data/columns/0/width", json!(1)),
        (
            "/1/document/data/cells/r/c",
            json!({"text":"ok","image":"no"}),
        ),
        (
            "/1/document/data/rows/0",
            json!({"kind":"element","id":"r","element":42}),
        ),
        ("/1/id", json!("graph")),
        ("/0/document", json!(42)),
    ];
    for (path, invalid) in paths {
        let mut data = views();
        *data.pointer_mut(path).unwrap() = invalid;
        assert!(save_at(&f.library(), "Story", 1, data).is_err(), "{path}");
        assert_eq!(f.bytes(), original);
    }
    let mut unknown: Value = serde_json::from_slice(&original).unwrap();
    unknown["schemaVersion"] = 99.into();
    fs::write(
        content_path::resolve(&f.library(), &f.record()).unwrap(),
        unknown.to_string(),
    )
    .unwrap();
    assert!(load_at(&f.library(), "Story").is_err());
}

#[test]
fn story_rename_rebinds_content_references_without_changing_their_uuids() {
    let f = Fixture::new();
    let linked = storage::create::<ObjectDocument>(
        || Ok(f.library()),
        CreateContentsInput {
            story_name: "Story".into(),
            name: "Person".into(),
            content_type: ContentType::Character,
        },
        &[],
    )
    .unwrap();
    let mut data = views();
    data[0]["document"]["nodes"][0]["data"]["contentsInfo"] =
        serde_json::to_value(&linked).unwrap();
    assert!(save_at(&f.library(), "Story", 0, data).is_ok());
    fs::rename(f.library().join("Story"), f.library().join("Renamed")).unwrap();
    let loaded = load_at(&f.library(), "Renamed").unwrap().unwrap();
    assert_eq!(
        loaded["views"][0]["document"]["nodes"][0]["data"]["contentsInfo"]["story_name"],
        "Renamed"
    );
    assert_eq!(
        loaded["views"][0]["document"]["nodes"][0]["data"]["contentsInfo"]["access_id"],
        linked.access_id
    );
}

use super::{object::ObjectDocument, storage};
use crate::file_ops::{
    backup_manager, content_path,
    contents_info::{ContentType, ContentsInfo, CreateContentsInput},
    document_manager::SaveDocumentError,
};
use serde_json::{json, Value};
use std::{fs, path::PathBuf};
use uuid::Uuid;

struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let root =
            std::env::temp_dir().join(format!("typenap-json-storage-test-{}", Uuid::new_v4()));
        fs::create_dir_all(root.join("TypeNap_Library/Story")).unwrap();
        Self(root)
    }
    fn library(&self) -> PathBuf {
        self.0.join("TypeNap_Library")
    }
    fn create(
        &self,
        kind: ContentType,
        name: &str,
        template_ids: &[String],
    ) -> Result<ContentsInfo, String> {
        storage::create::<ObjectDocument>(
            || Ok(self.library()),
            CreateContentsInput {
                story_name: "Story".into(),
                name: name.into(),
                content_type: kind,
            },
            template_ids,
        )
    }
    fn load(&self, info: &ContentsInfo) -> Value {
        storage::load::<ObjectDocument>(|| Ok(self.library()), info).unwrap()
    }
    fn save(&self, info: &ContentsInfo, value: Value) -> Result<(), Value> {
        storage::save::<ObjectDocument>(|| Ok(self.library()), info, value)
            .map_err(|error| serde_json::to_value(error).unwrap())
    }
    fn path(&self, info: &ContentsInfo) -> PathBuf {
        content_path::resolve(&self.library(), info).unwrap()
    }
    fn backup(&self, info: &ContentsInfo) -> PathBuf {
        self.0
            .join("Backup/Alive/Story")
            .join(self.path(info).with_extension("json").file_name().unwrap())
    }
    fn history(&self, info: &ContentsInfo) -> Vec<Value> {
        backup_manager::get_backup_history_at(&self.library(), &self.0.join("Backup/Alive"), info)
            .unwrap()
            .into_iter()
            .map(|entry| serde_json::from_str(&entry.content).unwrap())
            .collect()
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        assert_eq!(self.0.parent(), Some(std::env::temp_dir().as_path()));
        fs::remove_dir_all(&self.0).unwrap();
    }
}

#[test]
fn each_object_kind_round_trips_unknown_fields_rename_history_and_restore() {
    let fixture = Fixture::new();
    for kind in [
        ContentType::Character,
        ContentType::World,
        ContentType::Entity,
    ] {
        let info = fixture
            .create(kind, &format!("  Original_{}  ", kind.prefix()), &[])
            .unwrap();
        assert_eq!(info.name, format!("Original_{}", kind.prefix()));
        let initial = fixture.load(&info);
        assert_eq!(initial["templateStack"], json!([]));
        assert_eq!(
            initial.get("profile").is_some(),
            kind == ContentType::Character
        );
        let value = json!({"name": "日本語", "imagePaths": [], "items": [1, true, null], "custom": {"a/b": "羊🐑"}});
        fixture.save(&info, value.clone()).unwrap();
        let old_backup = fixture.backup(&info);
        let name = format!("Renamed_{}", kind.prefix());
        storage::rename::<ObjectDocument>(|| Ok(fixture.library()), &info, &name).unwrap();
        assert!(!old_backup.exists());
        assert_eq!(
            fixture.load(&info),
            value,
            "stale display name resolves by UUID"
        );
        let renamed = content_path::inspect("Story", &fixture.path(&info)).unwrap();
        assert_eq!(renamed.access_id, info.access_id);
        assert_eq!(renamed.name, name);
        assert_eq!(fixture.history(&info), vec![initial.clone(), value.clone()]);
        fixture.save(&info, initial.clone()).unwrap();
        assert_eq!(fixture.load(&info), initial);
        assert_eq!(fixture.history(&info).last(), Some(&initial));
        let metadata: Value = serde_json::from_slice(
            &fs::read(fixture.library().join("Story/story_metadata.json")).unwrap(),
        )
        .unwrap();
        assert!(metadata["contents"]
            .as_array()
            .unwrap()
            .iter()
            .any(|entry| entry["access_id"] == info.access_id && entry["name"] == name));
    }
}

#[test]
fn invalid_images_are_rejected_before_source_or_history_changes() {
    let fixture = Fixture::new();
    for kind in [
        ContentType::Character,
        ContentType::World,
        ContentType::Entity,
    ] {
        let info = fixture.create(kind, kind.prefix(), &[]).unwrap();
        let accepted =
            json!({"imagePaths": ["a.png", "b.png", "c.png"], "properties": {"role": "keeper"}});
        fixture.save(&info, accepted.clone()).unwrap();
        let history = fs::read(fixture.backup(&info)).unwrap();
        for rejected in [
            json!({"imagePaths": ["a.png", "b.png", "c.png", "d.png"]}),
            json!({"imagePaths": ["a.png", "a.png"]}),
            json!({"imagePaths": [null]}),
            json!({"imagePaths": [" "]}),
            json!({"imagePaths": "a.png"}),
        ] {
            assert_eq!(
                fixture.save(&info, rejected).unwrap_err()["kind"],
                "preparation"
            );
            assert_eq!(fixture.load(&info), accepted);
            assert_eq!(fs::read(fixture.backup(&info)).unwrap(), history);
        }
        fixture.save(&info, json!({"imagePaths": []})).unwrap();
    }
}

#[test]
fn templates_keep_snapshots_values_and_existing_scope_validation() {
    let fixture = Fixture::new();
    let id = Uuid::new_v4().to_string();
    let field = Uuid::new_v4().to_string();
    let definition = json!({"id": id, "name": "Profile", "scope": "character", "revision": 1,
        "fields": [{"id": field, "label": "Age", "type": "Number", "options": []}]});
    fs::create_dir_all(fixture.0.join("templates")).unwrap();
    fs::write(
        fixture.0.join("templates").join(format!("{id}.json")),
        definition.to_string(),
    )
    .unwrap();
    let info = fixture
        .create(ContentType::Character, "With template", &[id.clone()])
        .unwrap();
    let mut value = fixture.load(&info);
    assert_eq!(value["templateStack"][0]["definition"]["id"], id);
    value["templateStack"][0]["values"][&field] = json!(12);
    value["extra"] = json!({"retiredValues": {"unchanged": true}});
    fixture.save(&info, value.clone()).unwrap();
    assert_eq!(fixture.load(&info), value);
    let mut invalid = value.clone();
    invalid["templateStack"][0]["values"][&field] = json!("twelve");
    assert_eq!(
        fixture.save(&info, invalid).unwrap_err()["kind"],
        "preparation"
    );
    assert_eq!(fixture.load(&info), value);
    assert!(fixture
        .create(ContentType::World, "Wrong scope", &[id.clone()])
        .is_err());
    assert!(fixture
        .create(
            ContentType::Character,
            "Duplicate template",
            &[id.clone(), id]
        )
        .is_err());
    assert!(fixture
        .create(
            ContentType::Entity,
            "Missing",
            &[Uuid::new_v4().to_string()]
        )
        .is_err());
}

#[test]
fn conflicts_invalid_paths_corruption_and_wrong_kinds_keep_existing_errors() {
    let fixture = Fixture::new();
    let mut info = fixture
        .create(ContentType::Character, "Original", &[])
        .unwrap();
    fixture.create(ContentType::World, "Taken", &[]).unwrap();
    for name in ["taken", "../outside"] {
        assert!(storage::rename::<ObjectDocument>(|| Ok(fixture.library()), &info, name).is_err());
    }
    assert!(fixture
        .create(ContentType::Entity, "ORIGINAL", &[])
        .is_err());
    assert!(fixture.create(ContentType::Txt, "Wrong", &[]).is_err());
    fs::write(fixture.path(&info), "invalid JSON").unwrap();
    assert!(storage::load::<ObjectDocument>(|| Ok(fixture.library()), &info).is_err());
    info.content_type = ContentType::Txt;
    assert_eq!(
        storage::load::<ObjectDocument>(|| Ok(fixture.library()), &info).unwrap_err(),
        "Txt content must use txt_editor"
    );
    info.content_type = ContentType::Character;
    info.story_name = "../outside".into();
    assert!(storage::load::<ObjectDocument>(|| Ok(fixture.library()), &info).is_err());
    info.story_name = "Story".into();
    info.access_id = "../outside".into();
    assert!(storage::load::<ObjectDocument>(|| Ok(fixture.library()), &info).is_err());
}

#[test]
fn save_failure_stages_preserve_the_existing_ipc_error_contract() {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::{FILE_SHARE_READ, FILE_SHARE_WRITE};
    let fixture = Fixture::new();
    let info = fixture.create(ContentType::Entity, "Errors", &[]).unwrap();
    let initial = fixture.load(&info);
    let source_lock = fs::OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .open(fixture.path(&info))
        .unwrap();
    let error = fixture.save(&info, json!({"updated": true})).unwrap_err();
    assert_eq!(error["kind"], "atomicWrite");
    assert_eq!(fixture.load(&info), initial);
    drop(source_lock);

    let backup_lock = fs::OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .open(fixture.backup(&info))
        .unwrap();
    let updated = json!({"updated": true});
    assert_eq!(
        fixture.save(&info, updated.clone()).unwrap_err()["kind"],
        "backup"
    );
    assert_eq!(
        fixture.load(&info),
        updated,
        "backup failure occurs after the source write"
    );
    drop(backup_lock);

    let metadata = fixture.library().join("Story/story_metadata.json");
    fs::remove_file(&metadata).unwrap();
    fs::create_dir(&metadata).unwrap();
    assert_eq!(
        fixture
            .save(&info, json!({"updated": "again"}))
            .unwrap_err()["kind"],
        "metadata"
    );
    let missing =
        storage::save::<ObjectDocument>(|| Err("Path lookup failed".into()), &info, json!({}));
    assert!(matches!(
        missing,
        Err(SaveDocumentError::Preparation { .. })
    ));
}

#[test]
fn image_redirects_are_normalized_on_load_and_save_without_touching_other_fields() {
    let fixture = Fixture::new();
    let info = fixture.create(ContentType::World, "Images", &[]).unwrap();
    fs::create_dir_all(fixture.0.join("Image")).unwrap();
    let old = fixture
        .0
        .join("Image/user/old.png")
        .to_string_lossy()
        .replace('\\', "/");
    let new = fixture
        .0
        .join("Image/user/new.png")
        .to_string_lossy()
        .replace('\\', "/");
    fs::write(
        fixture.0.join("Image/.renames.json"),
        json!({(old.to_lowercase()): new}).to_string(),
    )
    .unwrap();
    let value = json!({"imagePaths": [old], "notes": old});
    fs::write(fixture.path(&info), value.to_string()).unwrap();
    let loaded = fixture.load(&info);
    assert_eq!(loaded["imagePaths"][0], new);
    assert_eq!(loaded["notes"], old);
    fixture.save(&info, value).unwrap();
    let saved: Value = serde_json::from_slice(&fs::read(fixture.path(&info)).unwrap()).unwrap();
    assert_eq!(saved, loaded);
}

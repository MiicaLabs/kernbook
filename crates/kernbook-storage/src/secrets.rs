use keyring::Entry;

const SERVICE_PREFIX: &str = "dev.kernbook.secrets";

pub fn set_secret(scope: &str, key: &str, value: &str) -> Result<(), String> {
    let service = format!("{SERVICE_PREFIX}.{scope}");
    let entry = Entry::new(&service, key).map_err(|e| e.to_string())?;
    entry.set_password(value).map_err(|e| e.to_string())
}

pub fn delete_secret(scope: &str, key: &str) -> Result<(), String> {
    let service = format!("{SERVICE_PREFIX}.{scope}");
    let entry = Entry::new(&service, key).map_err(|e| e.to_string())?;
    entry.delete_credential().map_err(|e| e.to_string())
}

pub fn get_secret_for_runtime(scope: &str, key: &str) -> Result<String, String> {
    let service = format!("{SERVICE_PREFIX}.{scope}");
    let entry = Entry::new(&service, key).map_err(|e| e.to_string())?;
    entry.get_password().map_err(|e| e.to_string())
}

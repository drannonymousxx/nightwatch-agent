const allowed = [
  "PATH", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "SYSTEMROOT",
  "TEMP", "TMP", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "TIRION_HOME",
];

export function environment() {
  return Object.fromEntries(
    Object.entries(process.env).filter(([key]) => allowed.includes(key.toUpperCase())),
  );
}

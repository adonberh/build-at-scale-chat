const migrationFilePattern = /^\d{3}_[a-z0-9_]+\.sql$/;

export function selectMigrationFiles(files: string[]) {
  return files.filter((file) => migrationFilePattern.test(file)).sort();
}

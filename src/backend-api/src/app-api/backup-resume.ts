import { promises as fs } from 'node:fs'

// A missing optional checkpoint list is normal. Other filesystem errors
// must not silently produce a backup that appears complete.
export async function resumeBackupExists(file: string): Promise<boolean> {
  try {
    if (!(await fs.lstat(file)).isFile()) throw new Error('resume backup source is not a regular file')
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

// Invalid or unreadable optional resume data must leave the existing list alone.
export async function readableResumeBackup(file: string): Promise<boolean> {
  try {
    return Array.isArray(JSON.parse(await fs.readFile(file, 'utf8')))
  } catch {
    return false
  }
}

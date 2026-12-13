import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { readableResumeBackup, resumeBackupExists } from './app-api/backup-resume'

test('optional resume backup accepts a JSON array, not malformed or missing data', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'resume-backup-test-'))
  try {
    const file = path.join(dir, 'resume.json')
    assert.equal(await resumeBackupExists(file), false)
    assert.equal(await readableResumeBackup(file), false)
    for (const [content, valid] of [['[]', true], ['[{"position":42}]', true], ['{', false], ['{}', false], ['null', false]] as const) {
      await fs.writeFile(file, content)
      assert.equal(await resumeBackupExists(file), true)
      assert.equal(await readableResumeBackup(file), valid)
    }
    await assert.rejects(resumeBackupExists(dir))
    const link = path.join(dir, 'link')
    await fs.symlink(file, link)
    await assert.rejects(resumeBackupExists(link))
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

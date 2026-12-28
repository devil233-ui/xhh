import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { __internals } from '../utils/srAuthkey.js'

// 真实客户端 BinaryVersion.bytes（星铁 4.8，246 字节）的 base64
const SAMPLE = Buffer.from(
  'AAhWNC44TGl2ZQELefoAAAAEAAAACAAAAAAAAAAAAAAAAAELefoAAAAAAAAAAAELefoAAAAAAAAAAAELefoAAAAAAAAAAAELefoAAAAAAAAAAAELefoADTIwMjYxMjEwLTAwMTIABFBST0QAAAAKU3RhcnRBc3NldAAPU3RhcnREZXNpZ25EYXRhAAo3YmRjZjg3Njg0ADUyMDI2MTIxMC0wMDEyLVY0LjhMaXZlLTE3NTI5MzM4LUNOUFJPRFdpbjQuOC4wLUNuTGl2ZQAgN2ZjZGRhMjJmM2VjMTFmMWI5OTlhNTlkNzBhNTE5ZDMBC3MRAQAA',
  'base64',
)

test('parseClientBuild 读出版本号与 dispatchSeed', () => {
  assert.deepEqual(__internals.parseClientBuild(SAMPLE), {
    version: 'CNPRODWin4.8.0',
    gameVersion: '4.8.0',
    dispatchSeed: '7bdcf87684',
  })
})

test('parseClientBuild 对无关内容返回 null', () => {
  assert.equal(__internals.parseClientBuild(Buffer.from('hello')), null)
  assert.equal(__internals.parseClientBuild(Buffer.from('CNPRODWin4.8.0')), null)
})

test('readClientBuild 按 XHH_SR_BINARY_VERSION 读取客户端文件', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'xhh-sr-build-'))
  const file = path.join(dir, 'BinaryVersion.bytes')
  writeFileSync(file, SAMPLE)
  process.env.XHH_SR_BINARY_VERSION = file
  try {
    const build = __internals.readClientBuild()
    assert.equal(build.version, 'CNPRODWin4.8.0')
    assert.equal(build.dispatchSeed, '7bdcf87684')
    assert.equal(build.file, file)
  } finally {
    delete process.env.XHH_SR_BINARY_VERSION
    rmSync(dir, { recursive: true, force: true })
  }
})

import { registerHooks } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const rootDir = process.cwd()

function resolveTsFile(candidatePath) {
  const candidates = [
    candidatePath,
    `${candidatePath}.ts`,
    `${candidatePath}.tsx`,
    path.join(candidatePath, 'index.ts'),
    path.join(candidatePath, 'index.tsx'),
  ]
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) {
      return pathToFileURL(c).href
    }
  }
  return null
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const target = path.join(rootDir, specifier.slice(2))
      const resolvedUrl = resolveTsFile(target)
      if (resolvedUrl) {
        return { url: resolvedUrl, shortCircuit: true }
      }
    }
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
      const parentDir = path.dirname(new URL(context.parentURL).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
      const target = path.resolve(parentDir, specifier)
      const resolvedUrl = resolveTsFile(target)
      if (resolvedUrl) {
        return { url: resolvedUrl, shortCircuit: true }
      }
    }
    return nextResolve(specifier, context)
  },
})

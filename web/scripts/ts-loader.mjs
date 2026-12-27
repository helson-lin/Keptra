import fs from 'node:fs'
import module from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC_ROOT = path.join(WEB_ROOT, 'src')
const EXTS = ['.ts', '.tsx', '.js', '.mjs']

function tryResolveFile(basePath) {
  if (fs.existsSync(basePath) && fs.statSync(basePath).isFile()) return basePath
  for (const ext of EXTS) {
    const candidate = basePath + ext
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate
  }
  for (const ext of EXTS) {
    const idx = path.join(basePath, 'index' + ext)
    if (fs.existsSync(idx) && fs.statSync(idx).isFile()) return idx
  }
  return null
}

module.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const target = tryResolveFile(path.join(SRC_ROOT, specifier.slice(2)))
      if (target) return { url: pathToFileURL(target).href, shortCircuit: true }
    }
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL))
      const target = tryResolveFile(path.resolve(parentDir, specifier))
      if (target) return { url: pathToFileURL(target).href, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url.startsWith('file:') && (url.endsWith('.ts') || url.endsWith('.tsx'))) {
      const filename = fileURLToPath(url)
      let source = fs.readFileSync(filename, 'utf8')
      source = source.replaceAll('import.meta.env', '({ VITE_PUBLIC_API_BASE_URL: "" })')
      const out = ts.transpileModule(source, {
        fileName: filename,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2023,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
        },
      })
      return { format: 'module', source: out.outputText, shortCircuit: true }
    }
    return nextLoad(url, context)
  },
})

// Offline release preparation only. Never apply these files to the Beta project.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { rolldown } from 'rolldown'
import { staging, mockRef } from '../config.mjs'

export async function prepare(ref, output) {
  if (!/^[a-z]{20}$/.test(ref) || ref === staging || ref === mockRef) throw Error('Expected a live project reference')
  await mkdir(output)
  for (const file of ['staging.sql', 'scheduler.sql', 'enable.sql']) {
    const source = await readFile(new URL(file, import.meta.url), 'utf8')
    const sql = source.replaceAll(staging, ref).replaceAll('beta_', 'live_')
      .replaceAll('beta-', 'live-').replaceAll('Beta only', 'Production only')
    if (/beta/i.test(sql) || sql.includes(staging)) throw Error('Mixed environments')
    await writeFile(output + '/' + (file === 'staging.sql' ? 'live.sql' : file), sql)
  }
  const bundle = await rolldown({
    input: new URL('edge.mjs', import.meta.url).pathname,
    platform: 'neutral',
  })
  try {
    const { output: [chunk] } = await bundle.generate({ format: 'esm' })
    const entry = '\nDeno.serve(req => handle(req, name => Deno.env.get(name), fetch, ' + JSON.stringify(ref) + '))\n'
    await writeFile(output + '/index.js', chunk.code + entry)
  } finally {
    await bundle.close()
  }
}

if (import.meta.main) await prepare(process.env.PRODUCTION_PROJECT_REF, process.argv[2])

import { readFileSync, appendFileSync } from 'node:fs'
const { categories, audits } = JSON.parse(readFileSync('evidence/mobile.json', 'utf8'))
for (const [category, min] of [
  ['performance', 85],
  ['accessibility', 95]
]) {
  const result = categories[category]
  const score = Math.round(result.score * 100)
  const line = 'Mobile Lighthouse ' + category + ' ' + score + '/100 (target ' + min + ')'
  console.log(line)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + '\n\n')
  if (score < min) {
    process.exitCode = 1
    for (const { id, weight } of result.auditRefs) {
      const audit = audits[id]
      if (weight && audit.score !== null && audit.score < 1)
        console.log(id, audit.score, audit.displayValue ?? audit.title)
    }
  }
}

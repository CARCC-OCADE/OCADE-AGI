import shared from '../../../eslint.config.shared.mjs'
export default [...shared, { files: ['index.ts'], languageOptions: { globals: { Deno: 'readonly' } } }]

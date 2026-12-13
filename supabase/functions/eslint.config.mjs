import shared from '../../eslint.config.shared.mjs'

export default [...shared, { files: ['ocade-intelligence/index.ts'], languageOptions: { globals: { Deno: 'readonly' } } }]

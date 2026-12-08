import shared from '../../eslint.config.shared.mjs'
export default [...shared, { files: ['*.ts'], languageOptions: { globals: { document: 'readonly', window: 'readonly', HTMLElement: 'readonly', HTMLInputElement: 'readonly', Response: 'readonly', fetch: 'readonly', setTimeout: 'readonly' } } }]

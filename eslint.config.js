// Flat config. Constitution Principle IV gate 2: this repo lints at --max-warnings 0 and must
// never acquire a baseline — see .specify/memory/constitution.md, "Gate 2 — zero warnings, and no
// baseline".
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';

export default [
    {
        ignores: ['dist/**', 'node_modules/**', '.specify/**', '.claude/**'],
    },
    {
        files: ['**/*.ts'],
        languageOptions: {
            parser: tsparser,
            parserOptions: { ecmaVersion: 2022, sourceType: 'module' },
        },
        plugins: { '@typescript-eslint': tseslint },
        rules: {
            ...tseslint.configs.recommended.rules,
            // Principle VII: "No `any`. A cast that launders an `any` is the same violation with
            // extra steps." These are errors here, not warnings — a warning would be a baseline
            // by another name.
            '@typescript-eslint/no-explicit-any': 'error',
            '@typescript-eslint/explicit-function-return-type': 'error',
            '@typescript-eslint/no-unsafe-assignment': 'off',
            'no-console': 'error',
        },
    },
];

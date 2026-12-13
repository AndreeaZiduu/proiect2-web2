import js from '@eslint/js';
import globals from 'globals';

const classicJsx = {
  rules: {
    'uses-react-factory': {
      create({ sourceCode }) {
        // The classic JSX transform emits calls to React.createElement.
        function markFactoryUsed(node) {
          if (node.name?.type === 'JSXIdentifier' && /^[A-Z]/.test(node.name.name)) {
            sourceCode.markVariableAsUsed(node.name.name, node);
          }
          sourceCode.markVariableAsUsed('React', node);
        }

        return { JSXOpeningElement: markFactoryUsed, JSXFragment: markFactoryUsed };
      },
    },
  },
};

export default [
  { ignores: ['dist/**'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['src/**/*.jsx'],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { 'classic-jsx': classicJsx },
    rules: { 'classic-jsx/uses-react-factory': 'error' },
  },
];

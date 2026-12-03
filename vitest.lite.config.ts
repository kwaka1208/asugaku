import { defineConfig } from 'vitest/config';

// 画面のビルドと同じく、'firebase/firestore' を軽量版（lite）に置き換えて、画面の読み書きを確かめる（npm run test:rules の中で実行する）
export default defineConfig({
  resolve: {
    alias: [{ find: /^firebase\/firestore$/, replacement: 'firebase/firestore/lite' }],
  },
  test: {
    include: ['tests/lite/**/*.test.ts'],
    testTimeout: 20000,
  },
});

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// satellite.js loads its WASM with top-level await, which the default worker format can't bundle.
export default defineConfig({ base: './', plugins: [react()], worker: { format: 'es' }, build: { target: 'esnext' } });

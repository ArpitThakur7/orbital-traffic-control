import { readFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { toRecord } from '../shared/orbit.ts';
import { readCatalog } from '../shared/types.ts';
import { screen } from './screener.ts';

const { file, from, to } = workerData as { file: string; from: number; to: number };
parentPort!.postMessage(await screen(readCatalog(JSON.parse(readFileSync(file, 'utf8'))).map(toRecord), from, to));

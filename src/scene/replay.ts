import * as THREE from 'three';
import { EVENTS, pacing, type History } from '../../shared/history.ts';
import { Outside } from './outside.ts';
import { Swarm } from './swarm.ts';

const NEAR = 20500, FAR = 104000; // km from the Earth's centre

/** 1957 to today, seen from outside. */
export class Replay extends Outside {
  private swarm: Swarm; private away = 0; private heat = 0;
  constructor(box: HTMLElement, private history: History, private upOn: (day: number) => number, onBeat: (day: number) => void) { const swarm = new Swarm(history); super(box, swarm, pacing(history.today), onBeat); this.swarm = swarm; }

  /** Far enough out, at some events, to see the ring where satellites seem to hang still. */
  protected stand(_: number, dt: number) {
    const T = this.T, at = (e: { day: number }) => this.pace.timeAt(e.day); let out = 0;
    for (const e of EVENTS) if (e.view === 'far') out = Math.max(out, THREE.MathUtils.smoothstep(T, at(e) - 3.5, at(e)) * (1 - THREE.MathUtils.smoothstep(T, at(e) + 5, at(e) + 9)));
    out = Math.max(out, 0.42 * THREE.MathUtils.smoothstep(T, this.pace.length - 8, this.pace.length));
    this.away += (out - this.away) * (this.still ? 1 : 1 - Math.exp(-dt * 2.2));
    return { far: NEAR * (FAR / NEAR) ** this.away, az: 0.9 + T * 0.0075, el: 0.3 };
  }

  protected paint(day: number, dt: number, eye: number[], px: number, rate: number) {
    // The breakup being told right now glows until the story moves on.
    const u = this.swarm.uniforms, e = [...EVENTS].reverse().find((e) => e.day <= day + 0.5), told = e?.launch && this.T - this.pace.timeAt(e.day) < 5.5;
    this.heat += ((told ? 1 : 0) - this.heat) * (this.still ? 1 : 1 - Math.exp(-dt * 3)); u.heat.value = this.heat;
    if (told) { u.hotA.value = this.history.pieces[e.launch![0]][1]; u.hotB.value = e.launch![1] ? this.history.pieces[e.launch![1]][1] : -1; }
    u.eye.value.set(eye[0], eye[1], eye[2]); u.sun.value.copy(this.sun); u.clock.value = this.clock; u.rate.value = Math.max(8, rate);
    this.swarm.set(day, this.upOn(day), px * (1 - 0.5 * this.away));
  }
}

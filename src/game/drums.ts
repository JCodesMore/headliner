// Drums on the five-lane highway. The play session (vendor/autochart, YARG's drum rules) judges; this file only
// reshapes what it reports so highway.ts can draw it without knowing about drums:
//   kick            -> the bar across the board (what the highway calls an open note)
//   red, yellow, blue, green pads -> lanes 1..4, so the default keys S D F G sit under their lanes (lane 0 stays empty)
// The session is played as plain 4-lane drums (proDrums: false): a tom key also hits a cymbal of its colour.

export const DRUM_SESSION = { proDrums: false } as const;
export const DRUM_KEYCAP_ACTIONS = ["kick", "red", "yellowTom", "blueTom", "greenTom"];
const SHIFT = 1;

function views(n: any): any[] {
  const out: any[] = [];
  const pads = (n.frets as number[]).map((l) => l + SHIFT);
  if (n.kick) out.push(Object.create(n, { open: { value: true }, frets: { value: [] }, sustain: { value: 0 } }));
  if (pads.length) out.push(Object.create(n, { open: { value: false }, frets: { value: pads }, sustain: { value: 0 } }));
  return out;
}

/** What the highway reads in place of the session: same stats, drum notes and pad pulses reshaped as above. */
export function drumView(session: any): any {
  const notes = (session.notes as any[]).flatMap(views);
  const lanes = [false, false, false, false, false];
  const held = { lanes, kick: false, open: false, mask: 0 };
  return {
    get notes() { return notes; },
    get stats() { return session.stats; },
    get heldLanes() {
      const h = session.heldLanes;
      for (let i = 0; i < 4; i++) lanes[i + SHIFT] = !!h.lanes[i];
      held.kick = !!h.kick;
      return held;
    },
  };
}

/** A "hit" or "miss" event's note, as the highway wants it: the one pad (or the kick) the event is about. */
export function drumEventNote(e: any): any {
  const n = e?.note;
  if (!n) return n;
  if (typeof e.lane === "number") return { open: false, frets: [e.lane + SHIFT] };
  if (e.pad && typeof e.pad.lane === "number") return { open: false, frets: [e.pad.lane + SHIFT] };
  const pads = (n.frets as number[] | undefined)?.map((l) => l + SHIFT) || [];
  return pads.length ? { open: false, frets: pads } : { open: true, frets: [] };
}

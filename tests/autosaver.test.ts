import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Autosaver, type SaveState } from '../web/src/autosaver.ts';

const failure = (status: number) => Object.assign(new Error(`status ${status}`), { status });

function setup(save: (content: string, version: number) => Promise<number>) {
  const states: SaveState['kind'][] = [];
  const spy = vi.fn(save);
  const saver = new Autosaver<string>({ version: 1, save: spy, onState: (state) => states.push(state.kind) });
  return { saver, save: spy, states };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('saves once after typing stops', async () => {
  const { saver, save, states } = setup(async (_content, version) => version + 1);
  saver.change('a');
  saver.change('ab');
  await vi.advanceTimersByTimeAsync(800);
  expect(save.mock.calls).toEqual([['ab', 1]]);
  expect(states.at(-1)).toBe('saved');
  expect(saver.hasUnsavedWork).toBe(false);
});

it('never overlaps saves: typing during a save is sent next, on the new version', async () => {
  let finishFirst = (_version: number) => {};
  const { saver, save } = setup((_content, version) =>
    version === 1 ? new Promise((resolve) => (finishFirst = resolve)) : Promise.resolve(version + 1),
  );
  saver.change('a');
  await vi.advanceTimersByTimeAsync(800);
  saver.change('ab');
  await vi.advanceTimersByTimeAsync(2000);
  expect(save).toHaveBeenCalledTimes(1);
  finishFirst(2);
  await vi.advanceTimersByTimeAsync(0);
  expect(save.mock.calls).toEqual([['a', 1], ['ab', 2]]);
});

it('keeps the text and retries when the connection drops', async () => {
  let online = false;
  const { saver, save, states } = setup(async (_content, version) => {
    if (!online) throw failure(0);
    return version + 1;
  });
  saver.change('a');
  await vi.advanceTimersByTimeAsync(800);
  expect(states.at(-1)).toBe('error');
  expect(saver.hasUnsavedWork).toBe(true);
  online = true;
  await vi.advanceTimersByTimeAsync(5000);
  expect(save).toHaveBeenLastCalledWith('a', 1);
  expect(states.at(-1)).toBe('saved');
});

it('stops saving after a conflict', async () => {
  const { saver, save, states } = setup(async () => {
    throw failure(409);
  });
  saver.change('a');
  await vi.advanceTimersByTimeAsync(800);
  saver.change('ab');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(save).toHaveBeenCalledTimes(1);
  expect(states.at(-1)).toBe('conflict');
});

it('accepts a newer version only when nothing is unsaved', async () => {
  const { saver, save } = setup(async (_content, version) => version + 1);
  saver.change('a');
  expect(saver.canAccept(5)).toBe(false);
  await vi.advanceTimersByTimeAsync(800);
  expect(saver.canAccept(2)).toBe(false);
  expect(saver.canAccept(5)).toBe(true);
  saver.accept(5);
  saver.change('b');
  await vi.advanceTimersByTimeAsync(800);
  expect(save).toHaveBeenLastCalledWith('b', 5);
});

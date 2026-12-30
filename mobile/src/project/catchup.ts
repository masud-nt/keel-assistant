import { create } from "zustand";
import type { Block } from "@pa/shared";
import type { Assistant } from "../assistant/assistant";
import { problemText } from "../assistant/problems";
import { onLeave } from "../core/leave";

export type Catchup = { text: string; blocks: Block[]; writing: boolean; problem?: string };

/** Kept while the app is open, so going back to a project doesn't ask again. */
const useStore = create<Record<string, Catchup>>(() => ({}));
onLeave(() => useStore.setState({}, true));
export const useCatchup = (projectId: string): Catchup | undefined => useStore((s) => s[projectId]);
export const forgetCatchup = (projectId: string) => useStore.setState({ [projectId]: undefined as never });

/** Has the assistant sum up where a project stands. */
export async function catchUp(assistant: Assistant, projectId: string): Promise<void> {
  if (useStore.getState()[projectId]?.writing) return;
  const show = (c: Catchup) => useStore.setState({ [projectId]: c });
  show({ text: "", blocks: [], writing: true });
  const blocksOf = (actions: Array<{ do: string }>) => actions.flatMap((a) => (a.do === "show" ? [(a as unknown as { block: Block }).block] : []));
  try {
    const { text, actions } = await assistant.ask({ mode: "catchup", focusId: projectId }, (p) => show({ text: p.text, blocks: blocksOf(p.actions), writing: true }));
    show({ text: text.trim(), blocks: blocksOf(actions), writing: false });
  } catch (e) {
    show({ text: "", blocks: [], writing: false, problem: problemText(e) });
  }
}

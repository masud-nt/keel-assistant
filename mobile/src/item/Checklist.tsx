import { useRef, useState } from "react";
import { View } from "react-native";
import Animated, { FadeInDown, LinearTransition } from "react-native-reanimated";
import type { Entry } from "@pa/shared";
import { AssistantError } from "../assistant/assistant";
import { problemText } from "../assistant/problems";
import { useCore } from "../core/context";
import { useColors } from "../theme/theme";
import { Field, Section, useLastChance, Working } from "../ui/bits";
import { Button, IconButton } from "../ui/Button";
import { haptic } from "../ui/haptics";
import { CheckCircle } from "../ui/ItemRow";
import { showToast } from "../ui/overlay";
import { Press } from "../ui/Press";
import { T } from "../ui/Text";
import { placeOf, stepsOf, withoutStep, withStep, withText, withToggled, type Step } from "./steps";

/** The steps of an item. The assistant can suggest them. */
export function Checklist({ e }: { e: Entry }) {
  const { edits, assistant, data } = useCore();
  const steps = stepsOf(e);
  const [adding, show] = useState("");
  const typed = useRef("");
  const setAdding = (text: string) => {
    typed.current = text;
    show(text);
  };
  const [thinking, setThinking] = useState(false);
  const [advice, setAdvice] = useState("");
  const save = (next: Step[]) => edits.set(e.id, { attrs: { steps: next.length ? next : null } });
  const latest = () => stepsOf(data.get().entries.get(e.id) ?? e);
  const add = () => {
    const text = typed.current.trim();
    setAdding("");
    if (text) save(withStep(latest(), text));
  };
  useLastChance(add);
  const change = (at: number, step: Step, how: (steps: Step[], at: number) => Step[]) => {
    const place = placeOf(latest(), at, step.t);
    if (place >= 0) save(how(latest(), place));
  };

  const breakDown = async () => {
    setThinking(true);
    setAdvice("");
    try {
      const { actions, text } = await assistant.ask({ mode: "steps", focusId: e.id });
      const found = actions.flatMap((a) => (a.do === "step" ? [a.title] : []));
      const now = data.get().entries.get(e.id);
      if (!found.length || !now) throw new AssistantError("unavailable");
      const have = new Set(stepsOf(now).map((s) => s.t.toLowerCase()));
      const undo = save([...stepsOf(now), ...found.filter((t) => !have.has(t.toLowerCase())).map((t) => ({ t }))]);
      haptic("done");
      setAdvice(text);
      showToast(`Added ${found.length} steps`, { label: "Undo", run: undo.undo });
    } catch (err) {
      showToast(problemText(err));
    } finally {
      setThinking(false);
    }
  };

  const done = steps.filter((s) => s.done).length;
  return (
    <View>
      <Section title="Steps" action={steps.length && !thinking ? `${done} of ${steps.length}` : undefined} />
      {steps.map((s, i) => (
        <Animated.View key={`${i}-${s.t}`} layout={LinearTransition.duration(180)} entering={FadeInDown.duration(200).delay(Math.min(i, 8) * 35)}>
          <StepRow
            s={s}
            onToggle={() => {
              haptic(s.done ? "tick" : "done");
              change(i, s, withToggled);
            }}
            onText={(t) => change(i, s, (now, at) => withText(now, at, t))}
            onRemove={() => change(i, s, withoutStep)}
          />
        </Animated.View>
      ))}
      {advice ? (
        <T v="small" c="ink2" style={{ marginTop: 8, marginBottom: 4 }}>
          {advice}
        </T>
      ) : null}
      <View style={{ flexDirection: "row", alignItems: "center", minHeight: 48 }}>
        <Field
          testID="add-step"
          value={adding}
          onChangeText={setAdding}
          placeholder={steps.length ? "Another step" : "Add a step"}
          maxLength={300}
          submitBehavior="submit"
          returnKeyType="next"
          onSubmitEditing={add}
          onBlur={add}
          style={{ flex: 1, height: 48 }}
        />
        {thinking ? <Working /> : <Button small icon="split" label="Break it down" onPress={() => void breakDown()} testID="break-down" />}
      </View>
    </View>
  );
}

function StepRow({ s, onToggle, onText, onRemove }: { s: Step; onToggle(): void; onText(t: string): void; onRemove(): void }) {
  const c = useColors();
  const [text, setText] = useState(s.t);
  const [editing, setEditing] = useState(false);
  const done = useRef(false);
  const save = () => {
    if (!done.current && text.trim() !== s.t) onText(text);
  };
  // An empty step goes away when the keyboard does, but not because someone looked at another app.
  useLastChance(() => editing && !!text.trim() && save());
  return (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 44 }}>
      <Press onPress={onToggle} accessibilityRole="checkbox" accessibilityState={{ checked: !!s.done }} accessibilityLabel={s.t} hitSlop={8} style={{ width: 34, height: 40, justifyContent: "center" }}>
        <CheckCircle done={!!s.done} size={20} />
      </Press>
      <Field
        value={text}
        onChangeText={setText}
        multiline
        submitBehavior="blurAndSubmit"
        maxLength={300}
        onFocus={() => setEditing(true)}
        onBlur={() => {
          setEditing(false);
          save();
        }}
        style={{ flex: 1, color: s.done ? c.ink3 : c.ink, textDecorationLine: s.done ? "line-through" : "none", paddingVertical: 8 }}
      />
      {editing ? (
        <IconButton
          icon="close"
          size={17}
          label={`Remove step ${s.t}`}
          onPress={() => {
            done.current = true;
            onRemove();
          }}
        />
      ) : null}
    </View>
  );
}

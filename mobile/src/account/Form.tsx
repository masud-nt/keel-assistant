import { useState, type Ref } from "react";
import { View, type TextInputProps } from "react-native";
import { useColors } from "../theme/theme";
import { Field, type InputRef } from "../ui/bits";
import { haptic } from "../ui/haptics";
import { Press } from "../ui/Press";
import { T } from "../ui/Text";
import { explain, wrongIn, type FormField, type Wrong } from "./words";

/** A labelled field in a form, with what is wrong with it underneath. */
export function InputBox({ label, error, secret, ref, onFocus, onBlur, ...rest }: TextInputProps & { label: string; error?: string; secret?: boolean; ref?: Ref<InputRef> }) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  return (
    <View>
      <T v="label" c="ink2" style={{ marginBottom: 7 }}>
        {label}
      </T>
      <View style={{ flexDirection: "row", alignItems: "center", height: 54, borderRadius: 15, paddingLeft: 16, backgroundColor: c.surface, borderWidth: focused || error ? 1.5 : 1, borderColor: error ? c.urgent : focused ? c.ink : c.line }}>
        <Field
          ref={ref}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          {...rest}
          secureTextEntry={secret && !shown}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[{ flex: 1, height: 52, paddingRight: 14 }, rest.style]}
        />
        {secret ? (
          <Press onPress={() => setShown(!shown)} accessibilityLabel={shown ? "Hide password" : "Show password"} hitSlop={8} style={{ height: 52, paddingHorizontal: 16, justifyContent: "center" }}>
            <T v="label" c="ink2">
              {shown ? "Hide" : "Show"}
            </T>
          </Press>
        ) : null}
      </View>
      {error ? (
        <T v="small" c="urgent" accessibilityLiveRegion="polite" style={{ marginTop: 7 }}>
          {error}
        </T>
      ) : null}
    </View>
  );
}

/** Why the whole form didn't go through. */
export const Failure = ({ text }: { text?: string }) => {
  const c = useColors();
  return text ? (
    <View style={{ backgroundColor: c.urgentSoft, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 13 }}>
      <T v="label" c="urgent" accessibilityLiveRegion="polite">
        {text}
      </T>
    </View>
  ) : null;
};

/** Checks a form, sends it once, and keeps what went wrong. */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<Wrong>({});
  const [failure, setFailure] = useState<string>();
  const submit = async (form: Partial<Record<FormField, string>>, work: () => Promise<unknown>): Promise<boolean> => {
    if (busy) return false;
    const bad = wrongIn(form);
    setWrong(bad);
    setFailure(undefined);
    if (Object.keys(bad).length) return false;
    setBusy(true);
    try {
      await work();
      haptic("done");
      return true;
    } catch (e) {
      const { field, text } = explain(e);
      if (field && field in form) setWrong({ [field]: text });
      else setFailure(text);
      return false;
    } finally {
      setBusy(false);
    }
  };
  /** Ties a field to the form: its text, and what is wrong with it until it is being corrected. */
  const field = (name: FormField, value: string, onChange: (value: string) => void) => ({
    value,
    error: wrong[name],
    onChangeText: (text: string) => {
      onChange(text);
      if (wrong[name]) setWrong({ ...wrong, [name]: undefined });
    },
  });
  return { busy, failure, field, submit };
}

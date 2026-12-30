import { useRef, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useStore } from "zustand";
import { Failure, InputBox, useSubmit } from "../account/Form";
import { GoogleButton } from "../account/GoogleButton";
import { session } from "../core/app";
import type { InputRef } from "../ui/bits";
import { Button } from "../ui/Button";
import { Page } from "../ui/Page";
import { Press } from "../ui/Press";
import { T } from "../ui/Text";

/** Signing in, and with `new` creating an account. */
export default function SignInScreen() {
  const fresh = !!useLocalSearchParams<{ new?: string }>().new;
  const { expired, account } = useStore(session.store);
  const known = expired && !fresh ? account?.user.email : undefined;
  const [name, setName] = useState("");
  const [email, setEmail] = useState(known ?? "");
  const [password, setPassword] = useState("");
  const [emailField, passwordField] = [useRef<InputRef>(null), useRef<InputRef>(null)];
  const { busy, failure, field, submit } = useSubmit();
  const go = () => void (fresh ? submit({ name, email, password }, () => session.signUp({ name, email, password })) : submit({ email, current: password }, () => session.signIn({ email, password })));
  return (
    <Page>
      <T v="display">{fresh ? "Create your account" : "Sign in"}</T>
      <T c="ink2" style={{ marginTop: 8 }}>
        {fresh ? "Nobody else who uses Keel sees your notes, and they follow you to your next phone." : "Everything you told Keel is where you left it."}
      </T>
      <View style={{ gap: 18, marginTop: 28 }}>
        {fresh ? <InputBox testID="name" label="Your name" {...field("name", name, setName)} autoFocus autoCapitalize="words" autoComplete="name" maxLength={80} returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => emailField.current?.focus()} /> : null}
        <InputBox
          ref={emailField}
          testID="email"
          label="Email"
          {...field("email", email, setEmail)}
          editable={!known}
          autoFocus={!fresh && !known}
          keyboardType="email-address"
          autoComplete="email"
          maxLength={200}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordField.current?.focus()}
        />
        <InputBox ref={passwordField} testID="password" label="Password" secret {...field(fresh ? "password" : "current", password, setPassword)} autoFocus={!!known} autoComplete={fresh ? "new-password" : "current-password"} placeholder={fresh ? "At least 8 characters" : undefined} maxLength={128} returnKeyType="go" onSubmitEditing={go} />
        <Failure text={failure} />
        <Button kind="primary" label={fresh ? "Create account" : "Sign in"} busy={busy} onPress={go} testID="submit" />
        <GoogleButton />
      </View>
      <View style={{ alignItems: "center", gap: 6, marginTop: 24 }}>
        {fresh ? null : <Choice label="Forgot your password?" onPress={() => router.push("/reset")} />}
        {known ? null : <Choice label={fresh ? "I have an account already" : "Create an account"} onPress={() => router.replace(fresh ? "/sign-in" : "/sign-in?new=1")} />}
      </View>
    </Page>
  );
}

const Choice = ({ label, onPress }: { label: string; onPress(): void }) => (
  <Press onPress={onPress} accessibilityLabel={label} style={{ paddingHorizontal: 16, height: 44, justifyContent: "center" }}>
    <T v="label" c="ink2">
      {label}
    </T>
  </Press>
);

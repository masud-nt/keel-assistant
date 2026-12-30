import { View } from "react-native";
import { Button } from "./Button";
import { closeSheet, openSheet } from "./overlay";
import { T } from "./Text";

type Question = { title: string; text: string; yes: string; no?: string; danger?: boolean; onYes(): void };

/** Asks before something that can't be taken back. Everything else can simply be undone. */
export const openConfirm = ({ title, text, yes, no = "Cancel", danger, onYes }: Question) =>
  openSheet(
    <View>
      <T v="title">{title}</T>
      <T c="ink2" style={{ marginTop: 8 }}>
        {text}
      </T>
      <View style={{ gap: 10, marginTop: 24 }}>
        <Button
          kind={danger ? "danger" : "primary"}
          label={yes}
          testID="confirm-yes"
          onPress={() => {
            closeSheet();
            onYes();
          }}
        />
        <Button kind="plain" label={no} onPress={closeSheet} testID="confirm-no" />
      </View>
    </View>,
  );

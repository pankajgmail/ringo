import { useState } from "react";
import { Alert, Linking, Platform, ScrollView, Text, View } from "react-native";
import { useAuth } from "./auth.tsx";
import { useApi } from "./api.ts";
import { Button, Card, ErrorBox, Icon, s } from "./ui.tsx";
import { c } from "./theme.ts";

const SUPPORT = "holdmenot.support@gmail.com";

function confirm(msg: string) {
  if (Platform.OS === "web") return Promise.resolve(window.confirm(msg));
  return new Promise<boolean>((res) => Alert.alert("Are you sure?", msg, [{ text: "Cancel", onPress: () => res(false) }, { text: "Delete", style: "destructive", onPress: () => res(true) }]));
}

/** Shown instead of the whole app once an account is blocked. The only things left to do are contact support, sign out or delete the account. */
export function Blocked({ onCheck, checking }: { onCheck: () => void; checking: boolean }) {
  const { signOut } = useAuth();
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  return (
    <View style={s.screen}>
      <ScrollView contentContainerStyle={[s.scroll, { flexGrow: 1, justifyContent: "center" }]}>
        <Card>
          <View style={{ alignItems: "center", gap: 10, paddingVertical: 8 }}>
            <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: c.badSoft, alignItems: "center", justifyContent: "center" }}>
              <Icon name="ban" size={28} color={c.bad} />
            </View>
            <Text style={{ color: c.text, fontSize: 20, fontWeight: "800", textAlign: "center" }} accessibilityRole="header">Your account is blocked</Text>
            <Text style={{ color: c.muted, fontSize: 14, lineHeight: 20, textAlign: "center" }}>
              A request on your account broke our rules on abusive, threatening or offensive language, so HoldMeNot has stopped all calls and messages for you.
            </Text>
            <Text style={{ color: c.muted, fontSize: 14, lineHeight: 20, textAlign: "center" }}>
              If you think this is a mistake, email{" "}
              <Text accessibilityRole="link" style={{ color: c.primaryText, fontWeight: "700" }} onPress={() => Linking.openURL(`mailto:${SUPPORT}?subject=${encodeURIComponent("Blocked account")}`)}>{SUPPORT}</Text>.
            </Text>
          </View>
          <View style={{ gap: 8, marginTop: 12 }}>
            <Button title="Email support" icon="mail" kind="secondary" onPress={() => Linking.openURL(`mailto:${SUPPORT}?subject=${encodeURIComponent("Blocked account")}`)} />
            <Button title="Check again" icon="refresh" kind="ghost" busy={checking} onPress={onCheck} />
            <Button title="Sign out" icon="back" kind="ghost" onPress={signOut} />
            <Button title="Delete my account" icon="trash" kind="danger" busy={busy}
              onPress={async () => {
                if (!(await confirm("This permanently deletes your profile, call history, messages and recordings. It can't be undone."))) return;
                setBusy(true); setErr(null);
                try { await api.deleteMe(); await signOut(); } catch (e) { setErr(e); } finally { setBusy(false); }
              }} />
            {err ? <ErrorBox error={err} /> : null}
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}

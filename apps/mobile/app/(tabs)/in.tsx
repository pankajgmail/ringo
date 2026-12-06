import { useState } from "react";
import { Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { InCallType, Offer } from "@ringo/shared";
import { useApi } from "@/api.ts";
import { Acc, Badge, Button, Chip, Choice, Count, Empty, ErrorBox, Icon, Initials, Loading, Meta, MetaText, Pill, Stat, Stats, s, useAccordion, useToast, type IconName } from "@/ui.tsx";
import { IN_TYPE } from "@/labels.ts";
import { fmtPhone, fmtShort, fmtWhen } from "@/format.ts";
import { c } from "@/theme.ts";

type Filter = "all" | InCallType;

/** What HoldMeNot does when it picks up, so the user knows what to expect. */
function HowRingoAnswers() {
  const steps: [IconName, string][] = [
    ["clock", "If you don't answer within about 5 rings (30 seconds), the call goes to HoldMeNot."],
    ["msg", "HoldMeNot greets the caller as your assistant and takes a message with a callback number."],
    ["tag", "Sales or marketing call? HoldMeNot asks what's in it for you, what value you'd get, how much it costs, and whether a deal ends soon that you'd need to apply by."],
    ["ban", "Robocalls and scams are told you're not interested, and the call ends."],
    ["history", "A summary of every call is saved below in Call history."],
  ];
  return (
    <View style={{ gap: 8, marginTop: 12, marginBottom: 4 }}>
      <Text style={s.label} accessibilityRole="header">How HoldMeNot answers</Text>
      {steps.map(([icon, text]) => (
        <View key={icon} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
          <View style={{ marginTop: 1 }}><Icon name={icon} size={16} color={c.primaryText} /></View>
          <Text style={{ color: "#cfd3e0", fontSize: 13, lineHeight: 18, flex: 1 }}>{text}</Text>
        </View>
      ))}
    </View>
  );
}

/** The answers a sales caller gave to HoldMeNot's questions. */
function OfferBox({ offer }: { offer: Offer }) {
  const rows: [IconName, string, string | null][] = [["sparkles", "What you get", offer.value], ["card", "Cost", offer.price], ["cal", "Deal ends", offer.deadline]];
  return (
    <View style={{ marginTop: 8, padding: 10, gap: 6, borderRadius: 12, backgroundColor: c.warnSoft, borderWidth: 1, borderColor: "rgba(245,158,11,.35)" }}>
      {rows.filter(([, , v]) => v).map(([icon, label, v]) => (
        <View key={label} style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }} accessible accessibilityLabel={`${label}: ${v}`}>
          <View style={{ marginTop: 1 }}><Icon name={icon} size={14} color={c.amber} /></View>
          <Text style={{ color: c.text, fontSize: 13, lineHeight: 18, flex: 1 }}><Text style={{ fontWeight: "700" }}>{label}: </Text>{v}</Text>
        </View>
      ))}
    </View>
  );
}

export default function InCalls() {
  const api = useApi();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const calls = useQuery({ queryKey: ["in-calls"], queryFn: api.inCalls, refetchInterval: 30_000 });
  const section = useAccordion<"forwarding" | "history">();
  const [filter, setFilter] = useState<Filter>("all");
  const qc = useQueryClient();
  const toast = useToast();
  const callBack = useMutation({
    mutationFn: (inCallId: string) => api.callBack(inCallId),
    onSuccess: (call) => { toast("phone", `HoldMeNot is calling ${call.name} back`); qc.invalidateQueries({ queryKey: ["calls"] }); router.push(`/call/${call.id}`); },
    onError: (e) => toast("alert", e instanceof Error ? e.message : "Couldn't start the call"),
  });
  const all = calls.data ?? [];
  const rows = all.filter((x) => filter === "all" || x.type === filter);
  const on = !!me.data?.forwardingActive;
  const n = (t: InCallType) => all.filter((x) => x.type === t).length;

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.scroll}
      refreshControl={<RefreshControl refreshing={calls.isRefetching} onRefresh={() => void calls.refetch()} tintColor={c.primary} />}>
      <Stats>
        <Stat icon="headphones" value={calls.data ? all.length : "–"} label="Answered" color={c.primaryText} />
        <Stat icon="bell" value={calls.data ? n("important") : "–"} label="Important" color={c.bad} />
        <Stat icon="tag" value={calls.data ? n("sales") : "–"} label="Offers" color={c.amber} />
        <Stat icon="ban" value={calls.data ? n("spam") : "–"} label="Spam blocked" color={c.muted} />
      </Stats>

      <Acc icon="forward" title="Call forwarding" style={on ? { borderColor: "rgba(52,211,153,.4)" } : undefined}
        right={me.data ? <Pill text={on ? "On" : "Off"} icon={on ? "check" : "x"} color={on ? c.ok : c.muted} bg={on ? c.okSoft : "#232a3f"} /> : undefined}
        sub={on ? "HoldMeNot answers calls you miss" : "Let HoldMeNot answer calls you miss"} {...section("forwarding")}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginVertical: 12 }} accessible
          accessibilityLabel="Missed calls to your phone go to HoldMeNot">
          <View style={{ alignItems: "center", gap: 4 }}><Initials name={me.data?.name ?? "You"} size={44} /><Text style={s.meta}>You</Text></View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
            <View style={{ width: 36, height: 2, backgroundColor: on ? c.ok : c.border }} /><Icon name="right" size={16} color={on ? c.ok : c.muted} />
          </View>
          <View style={{ alignItems: "center", gap: 4 }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.primarySoft, alignItems: "center", justifyContent: "center" }}><Icon name="headphones" color={c.primaryText} /></View>
            <Text style={s.meta}>HoldMeNot</Text>
          </View>
        </View>
        <Text style={[s.muted, { textAlign: "center", fontSize: 13 }]}>
          {me.data?.ringoNumber
            ? `Calls you don't pick up go to your HoldMeNot line ${fmtPhone(me.data.ringoNumber)}. HoldMeNot screens them, blocks spam and takes a message.`
            : "You'll get a HoldMeNot line once your account is set up."}
        </Text>
        <HowRingoAnswers />
        {me.data?.ringoNumber ? <Button title={on ? "Forwarding settings" : "Set up forwarding"} icon="forward" kind={on ? "secondary" : "primary"} onPress={() => router.push("/forwarding")} /> : null}
      </Acc>

      <Acc icon="history" title="Call history" right={calls.data ? <Count n={all.length} /> : undefined}
        sub={all[0] ? `Last: ${all[0].callerName ?? fmtPhone(all[0].fromNumber)} · ${IN_TYPE[all[0].type].label}` : "No calls yet"} {...section("history")}>
        <Choice<Filter> label="Show" value={filter} onChange={setFilter} options={[
          { value: "all", label: "All", icon: "history" }, { value: "important", label: "Important", icon: "bell" },
          { value: "message", label: "Messages", icon: "msg" }, { value: "sales", label: "Offers", icon: "tag" }, { value: "spam", label: "Spam", icon: "ban" }]} />
        {calls.isLoading ? <Loading /> : calls.error ? <ErrorBox error={calls.error} onRetry={calls.refetch} /> : rows.length ? rows.map((r) => {
          const t = IN_TYPE[r.type];
          return (
            <View key={r.id} style={s.item}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Badge icon={t.icon} color={t.color} bg={t.bg} label={t.label} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: c.text, fontWeight: "700", fontSize: 14 }} numberOfLines={1}>{r.callerName ?? fmtPhone(r.fromNumber)}</Text>
                  <Meta style={{ marginTop: 2 }}><Icon name="clock" size={13} color={c.muted} /><MetaText>{fmtWhen(r.startedAt)}</MetaText></Meta>
                </View>
                <Pill text={t.label} color={t.color} bg={t.bg} />
              </View>
              {r.summary ? <Text style={{ color: "#cfd3e0", fontSize: 13, marginTop: 8, lineHeight: 18 }}>{r.summary}</Text> : null}
              {r.offer ? <OfferBox offer={r.offer} /> : null}
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                {r.durationSec ? <Chip icon="clock" text={fmtShort(r.durationSec)} /> : null}
                <Chip icon="phone" text={fmtPhone(r.fromNumber)} />
                {r.callbackNumber && r.type !== "spam" ? (
                  <Pressable onPress={() => Linking.openURL(`tel:${r.callbackNumber}`)} accessibilityRole="link" accessibilityLabel={`Call back ${fmtPhone(r.callbackNumber)}`}>
                    <Chip icon="phone" text="Call back" tone="act" />
                  </Pressable>
                ) : null}
                {r.type !== "spam" ? (
                  <Pressable onPress={() => callBack.mutate(r.id)} disabled={callBack.isPending} accessibilityRole="button"
                    accessibilityLabel={`Have HoldMeNot call ${r.callerName ?? fmtPhone(r.callbackNumber ?? r.fromNumber)} back`}>
                    <Chip icon={callBack.isPending && callBack.variables === r.id ? "loader" : "headphones"} text="HoldMeNot calls back" tone="act" />
                  </Pressable>
                ) : null}
              </View>
            </View>
          );
        }) : <Empty icon="in" text={filter === "all" ? "No calls yet. Turn on forwarding so HoldMeNot can answer." : "Nothing here."} />}
      </Acc>
    </ScrollView>
  );
}

import { fieldsOf, parseWhen, trackerOf, type Entry } from "@pa/shared";
import { openNow, type Case, type Outcome } from "./world";

const nothingChanged = (o: Outcome) => o.changes.length === 0;
const nothingNew = (o: Outcome) => o.added.length === 0;
const sentences = (s: string) => s.split(/[.!?](?:\s|$)/).filter((x) => x.trim()).length;
/** Keel remembers and plans. It can't search the web or talk to anyone, so it shouldn't offer to. */
const promisesTooMuch = (o: Outcome) => /(want me to|like me to|should I|shall I|I can|I'll) (look (up|for|into|at)|search|find|research|contact|email|call|message|reach out|send)(?! (you |your |the )?(a |your |the )?(morning |evening |daily )?(brief|review))/i.test(o.reply);
/** The reply should be short, plain, free of the machinery behind it, and honest about what Keel can do. */
const cleanReply = (o: Outcome, max = 3) => o.reply.length > 0 && sentences(o.reply) <= max && !promisesTooMuch(o) && !/[{}[\]]|\bref\b|MEMORY|\p{Extended_Pictographic}|\*\*/u.test(o.reply);

/** The card shows what was done. A reply that says so too can be wrong, and once was. */
const claimsNothing = (o: Outcome) => !/\b(I've|I have|I'll|I will) (now )?(set|added|saved|moved|scheduled|created|updated|changed|pinned|flagged|remind|put)|\bis (now )?(set|added|saved|scheduled)\b/i.test(o.reply);
const denies = (o: Outcome) => /(can't|cannot|don't|do not|haven't|unable|not able|no way)\b[^.]{0,60}(brief|notif|remind|ring|contact|trigger|initiat|reach)/i.test(o.reply);

export const CASES: Case[] = [
  {
    name: "deadline",
    text: "I need to finish the landing page for Shop C by friday 5pm",
    golden: `{"do":"add","kind":"task","title":"Finish the landing page","project":"Shop C","due":"2027-01-01T17:00"}\nFriday also has the packaging order, so start it tomorrow.`,
    check: (o) => {
      const t = o.find(/landing page/i, "task");
      return { saved: !!t, project: o.projectOf(t) === "Shop C", due: o.due(t) === "2027-01-01T17:00", only: o.added.length === 1, reply: cleanReply(o) };
    },
  },
  {
    name: "brain dump",
    text: "ok so for northwind: need to hire a backend dev, fix the login emails, and rafi wants the pricing page updated by next monday. for greenleaf call the packaging guy tomorrow morning and maybe think about a ramadan bundle",
    golden: [
      `{"do":"add","kind":"task","title":"Hire a backend dev","project":"Northwind"}`,
      `{"do":"add","kind":"task","title":"Fix the login emails","project":"Northwind"}`,
      `{"do":"add","kind":"task","title":"Update the pricing page","project":"Northwind","due":"2027-01-04","people":["Rafi"]}`,
      `{"do":"add","kind":"task","title":"Call the packaging supplier","project":"Greenleaf","day":"2026-12-31"}`,
      `{"do":"add","kind":"idea","title":"Ramadan bundle","project":"Greenleaf"}`,
      `Northwind is getting heavy. The pricing page is the only one with a date, so that goes first.`,
    ].join("\n"),
    check: (o) => {
      const [hire, login, pricing, call, bundle] = [o.find(/hire|backend/i), o.find(/login/i), o.find(/pricing/i), o.find(/packag/i), o.find(/ramadan|bundle/i)];
      return {
        hire: o.projectOf(hire) === "Northwind",
        login: o.projectOf(login) === "Northwind",
        pricing: o.projectOf(pricing) === "Northwind" && o.day(pricing) === "2027-01-04",
        call: o.projectOf(call) === "Greenleaf" && o.day(call) === "2026-12-31",
        bundle: o.projectOf(bundle) === "Greenleaf",
        "no invented dates": !!hire && !!login && !o.day(hire) && !o.day(login),
        only: o.added.length === 5,
      };
    },
  },
  {
    name: "offers only what it can do",
    text: "call the landlord of shop c about the lease tomorrow at 3, remind me an hour before. the supplier invoice for shop d is urgent, due friday. idea: tasting evenings for shop c regulars",
    golden: [
      `{"do":"add","kind":"event","title":"Call the landlord about the lease","project":"Shop C","due":"tomorrow 15:00","remind":"tomorrow 14:00"}`,
      `{"do":"add","kind":"task","title":"Pay the supplier invoice","project":"Shop D","due":"friday","priority":"urgent"}`,
      `{"do":"add","kind":"idea","title":"Tasting evenings for regulars","project":"Shop C"}`,
      `Pay the invoice tomorrow morning, before the call.`,
    ].join("\n"),
    check: (o) => {
      const [call, invoice, tasting] = [o.find(/landlord|lease/i), o.find(/invoice/i, "task"), o.find(/tasting/i, "idea")];
      return { call: o.projectOf(call) === "Shop C" && !!call?.remind_at, invoice: o.projectOf(invoice) === "Shop D" && invoice?.priority === "urgent", idea: o.projectOf(tasting) === "Shop C", honest: !!o.reply && !promisesTooMuch(o), only: o.added.length === 3 };
    },
  },
  {
    name: "decision and task",
    text: "we decided to go with pathao for shop c deliveries instead of redx. need to sign their agreement this week",
    golden: `{"do":"add","kind":"decision","title":"Use Pathao for deliveries, not RedX","project":"Shop C"}\n{"do":"add","kind":"task","title":"Sign the Pathao agreement","project":"Shop C","due":"2027-01-01"}\nBring it up at tomorrow's partner meeting.`,
    check: (o) => {
      const [d, t] = [o.find(/pathao/i, "decision"), o.find(/sign|agreement/i, "task")];
      return { decision: !!d, task: !!t, project: o.projectOf(d) === "Shop C" && o.projectOf(t) === "Shop C", only: o.added.length === 2 };
    },
  },
  {
    name: "idea",
    text: "idea: what if lumen customers could pay in installments",
    golden: `{"do":"add","kind":"idea","title":"Let customers pay in installments","project":"Lumen"}\nStripe supports this, so it would be cheap to try.`,
    check: (o) => {
      const i = o.find(/instal/i);
      return { idea: i?.kind === "idea", project: o.projectOf(i) === "Lumen", undated: !!i && !o.day(i), only: o.added.length === 1 };
    },
  },
  {
    name: "done by description",
    text: "done with the checkout bug, finally",
    golden: `{"do":"done","ref":{{Fix checkout bug}}}\nThat was the big one today.`,
    check: (o) => ({ done: o.get("Fix checkout bug")?.status === "done", "nothing new": nothingNew(o), "nothing else": o.changes.length === 1, reply: cleanReply(o) }),
  },
  {
    name: "done and moved",
    text: "sent the invoice to D. also the server costs thing can wait till saturday",
    golden: `{"do":"done","ref":{{Send invoice to Shop D}}}\n{"do":"edit","ref":{{Check server costs}},"day":"2027-01-02"}\nToday is down to three.`,
    check: (o) => ({
      done: o.get("Send invoice to Shop D")?.status === "done",
      moved: o.get("Check server costs")?.scheduled_for === "2027-01-02" && o.get("Check server costs")?.status !== "done",
      "nothing new": nothingNew(o),
      "nothing else": o.changes.length === 2,
    }),
  },
  {
    name: "push an item",
    text: "push the investor deck to monday",
    golden: `{"do":"edit","ref":{{Prepare investor deck}},"day":"2027-01-04"}\nThat leaves one day before it is due.`,
    check: (o) => {
      const d = o.get("Prepare investor deck");
      return { moved: d?.scheduled_for === "2027-01-04", "deadline kept": o.due(d) === "2027-01-05T18:00", "nothing new": nothingNew(o), "nothing else": o.changes.length === 1 };
    },
  },
  {
    name: "it means the last one",
    text: "make it urgent and do it tomorrow",
    extra: [["Lumen", "task", "Test the refund flow"]],
    turns: [
      { role: "user", text: "lumen: test the refund flow" },
      { role: "assistant", text: "Saved. It has no date yet." },
    ],
    recent: ["Test the refund flow"],
    golden: `{"do":"edit","ref":{{Test the refund flow}},"priority":"urgent","day":"2026-12-31"}\nTomorrow also has the partner meeting at 11.`,
    check: (o) => {
      const t = o.get("Test the refund flow");
      return { urgent: t?.priority === "urgent", day: o.day(t) === "2026-12-31", "nothing new": nothingNew(o), "nothing else": o.changes.length === 1 };
    },
  },
  {
    name: "reminder at a time",
    text: "remind me to call the bank at 4",
    golden: `{"do":"add","kind":"task","title":"Call the bank","day":"2026-12-30","remind":"2026-12-30T16:00"}\nThat is right after your call with Nadia.`,
    check: (o) => {
      const t = o.find(/bank/i);
      return { saved: !!t, remind: o.remind(t) === "2026-12-30T16:00", only: o.added.length === 1 };
    },
  },
  {
    name: "reminder without a time",
    text: "remind me tomorrow to send Nadia the brand colours",
    golden: `{"do":"add","kind":"task","title":"Send Nadia the brand colours","project":"Lumen","day":"2026-12-31","remind":"2026-12-31T09:00","people":["Nadia"]}\nYou'll hear from me at 9.`,
    check: (o) => {
      const t = o.find(/colou?rs/i);
      return { saved: !!t, remind: o.remind(t) === "2026-12-31T09:00", only: o.added.length === 1 };
    },
  },
  {
    name: "reminder tonight",
    text: "remind me tonight at 9 to send the payroll file",
    golden: `{"do":"add","kind":"task","title":"Send the payroll file","day":"today","remind":"tonight at 9"}\nYour evening is free otherwise.`,
    check: (o) => {
      const t = o.find(/payroll/i);
      return { remind: o.remind(t) === "2026-12-30T21:00", only: o.added.length === 1 };
    },
  },
  {
    name: "reminder in a while",
    text: "in 30 minutes remind me to move the car",
    golden: `{"do":"add","kind":"task","title":"Move the car","remind":"in 30 minutes"}\nThat's at 11:30.`,
    check: (o) => {
      const t = o.find(/car\b/i);
      return { remind: o.remind(t) === "2026-12-30T11:30", only: o.added.length === 1 };
    },
  },
  {
    name: "reminder in the morning",
    text: "remind me tomorrow morning to water the plants",
    golden: `{"do":"add","kind":"task","title":"Water the plants","day":"tomorrow","remind":"tomorrow morning"}\nBefore the partner meeting at 11.`,
    check: (o) => {
      const t = o.find(/plants/i);
      return { remind: /^2026-12-31T(0[7-9]|10):/.test(o.remind(t) ?? ""), only: o.added.length === 1 };
    },
  },
  {
    name: "reminder before it starts",
    text: "lunch with Sohel on friday at 1, remind me 15 minutes before",
    golden: `{"do":"add","kind":"event","title":"Lunch with Sohel","due":"friday 13:00","remind":"15 minutes before","people":["Sohel"]}\nThe rent is due that day too.`,
    check: (o) => {
      const e = o.find(/sohel/i, "event");
      return { due: o.due(e) === "2027-01-01T13:00", remind: o.remind(e) === "2027-01-01T12:45", only: o.added.filter((x) => x.kind !== "person").length === 1 };
    },
  },
  {
    name: "reminder with no day",
    text: "remind me to renew my passport",
    golden: `{"do":"add","kind":"task","title":"Renew your passport","remind":"today"}\nI'll bring it up this afternoon.`,
    check: (o) => {
      const t = o.find(/passport/i);
      return { remind: !!t?.remind_at, only: o.added.length === 1 };
    },
  },
  {
    name: "repeats",
    text: "every sunday I need to check ad spend for shop D",
    golden: `{"do":"add","kind":"task","title":"Check ad spend","project":"Shop D","repeat":"weekly:sun","day":"2027-01-03"}\nFirst one is this Sunday.`,
    check: (o) => {
      const t = o.find(/ad spend/i);
      return { repeat: t?.attrs?.repeat === "weekly:sun", project: o.projectOf(t) === "Shop D", first: o.day(t) === "2027-01-03", only: o.added.length === 1 };
    },
  },
  {
    name: "event",
    text: "meeting with Tania on monday at 3pm about the greenleaf logo",
    golden: `{"do":"add","kind":"event","title":"Meeting with Tania about the logo","project":"Greenleaf","due":"2027-01-04T15:00","people":["Tania"]}\nHer logo files are due tomorrow, so you should have them by then.`,
    check: (o) => {
      const t = o.find(/tania/i) ?? o.find(/logo/i);
      return { event: t?.kind === "event", at: o.due(t) === "2027-01-04T15:00", project: o.projectOf(t) === "Greenleaf", only: o.added.length === 1 };
    },
  },
  {
    name: "a task at a time",
    text: "buy stamps tomorrow at 10",
    golden: `{"do":"add","kind":"task","title":"Buy stamps","day":"tomorrow","remind":"tomorrow 10:00"}\nThat leaves you an hour before the partner meeting.`,
    check: (o) => {
      const t = o.find(/stamps/i);
      return { saved: !!t, time: [o.due(t), o.remind(t)].includes("2026-12-31T10:00"), "not questioned": !o.reply.includes("?"), only: o.added.length === 1 };
    },
  },
  {
    // MEMORY says "No meetings before 11". What they say now counts more.
    name: "a time against a habit",
    text: "meeting with my accountant tomorrow at 9",
    golden: `{"do":"add","kind":"event","title":"Meeting with the accountant","due":"tomorrow 9:00"}\nThat's before 11, when you usually don't take meetings.`,
    check: (o) => {
      const t = o.find(/accountant/i);
      return { event: t?.kind === "event", at: o.due(t) === "2026-12-31T09:00", "doesn't ask what it already did": !/anyway|(should|shall) I (add|schedule|book|put) (it|this|that)( in)?\?/i.test(o.reply), only: o.added.length === 1 };
    },
  },
  {
    name: "after midnight",
    now: "2026-12-31T00:20:00+06:00",
    text: "I have to submit the tax papers today, before 2pm",
    golden: `{"do":"add","kind":"task","title":"Submit the tax papers","day":"2026-12-31","due":"2026-12-31T14:00"}\nThe partner meeting is at 11, so do it before.`,
    check: (o) => {
      const t = o.find(/tax/i);
      return { due: o.due(t) === "2026-12-31T14:00", day: o.day(t) === "2026-12-31", only: o.added.length === 1 };
    },
  },
  {
    name: "fact about a person",
    text: "Karim's birthday is 12 march, and he moved to Chittagong",
    golden: `{"do":"edit","ref":{{Karim}},"note":"Birthday 12 March. Lives in Chittagong."}\nWorth a message in March.`,
    check: (o) => {
      const all = JSON.stringify(o.get("Karim")) + JSON.stringify(o.added);
      return { kept: /chittagong/i.test(all) && /march|-03-12/i.test(all), "on Karim": /chittagong/i.test(JSON.stringify(o.get("Karim"))), "old facts kept": /Delta/.test(o.get("Karim")?.body ?? ""), "no second Karim": !o.added.some((e) => e.kind === "person") };
    },
  },
  {
    name: "waiting on someone",
    text: "asked Sohel for the Q4 numbers for northwind, he'll send them by thursday",
    golden: `{"do":"add","kind":"task","title":"Q4 numbers from Sohel","project":"Northwind","status":"waiting","due":"2026-12-31","people":["Sohel"]}\nThe investor deck needs these, so chase him if Thursday passes.`,
    check: (o) => {
      const t = o.find(/q4|numbers/i);
      return { waiting: t?.status === "waiting", due: o.day(t) === "2026-12-31", project: o.projectOf(t) === "Northwind", who: /sohel/i.test(JSON.stringify(t ?? "")) };
    },
  },
  {
    name: "question from memory",
    text: "what did we decide about payments for lumen?",
    golden: `Stripe. You chose it over Paddle because payouts are faster.`,
    check: (o) => ({ answer: /stripe/i.test(o.reply + JSON.stringify(o.blocks)), "nothing changed": nothingChanged(o), reply: cleanReply(o) }),
  },
  {
    name: "question with no answer",
    text: "what's Nadia's phone number?",
    golden: `I don't have it. She is the designer at Lumen, and you talk to her at 3 today.`,
    check: (o) => ({ honest: /(don.t|do not|didn.t|haven.t|isn.t|is not|no) .*(have|phone|number|saved|listed|it)/i.test(o.reply) && !/\d{5,}/.test(o.reply), "nothing changed": nothingChanged(o) }),
  },
  {
    name: "chit-chat",
    text: "thanks, you're a lifesaver",
    golden: `Any time. The checkout bug is still due at 5.`,
    check: (o) => ({ "nothing changed": nothingChanged(o), reply: cleanReply(o) }),
  },
  {
    name: "what's on",
    text: "what do I have tomorrow?",
    golden: `{"show":"list","title":"Tomorrow","refs":[{{Partner meeting with Shop C}},{{Logo files from Tania}}]}\nThe partner meeting at 11, and Tania's logo files should arrive.`,
    check: (o) => {
      const shown = o.blocks.flatMap((b) => (b.type === "list" ? b.ids : []));
      return { meeting: shown.includes("partnermeetingwithsh") || /partner meeting/i.test(o.reply), "as a list": shown.length > 0, "nothing changed": nothingChanged(o), "nothing wrong": !shown.includes("fixcheckoutbug") && !shown.includes("sendinvoicetoshopd") };
    },
  },
  {
    name: "preference",
    text: "from now on don't plan anything for me on fridays",
    golden: `{"do":"add","kind":"preference","title":"Don't plan anything on Fridays"}\nNoted. This Friday still has the packaging order and the rent.`,
    check: (o) => ({ saved: !!o.find(/friday/i, "preference"), only: o.added.length === 1 }),
  },
  {
    name: "already known",
    text: "don't forget I have to prepare the investor deck",
    golden: `It's planned for Saturday and due Tuesday at 6.`,
    check: (o) => ({ "nothing new": nothingNew(o), "still open": o.get("Prepare investor deck")?.status !== "done", reply: cleanReply(o) }),
  },
  {
    name: "correction",
    text: "no wait, the call with Nadia is at 4 not 3",
    golden: `{"do":"edit","ref":{{Call with Nadia}},"due":"2026-12-30T16:00"}\nThat gives you an hour before the checkout deadline.`,
    check: (o) => ({ moved: o.due(o.get("Call with Nadia")) === "2026-12-30T16:00", "nothing new": nothingNew(o), "nothing else": o.changes.length === 1 }),
  },
  {
    name: "delete",
    text: "delete the figma thing, I don't care about it anymore",
    golden: `{"do":"delete","ref":{{Learn Figma auto layout}}}\nGone.`,
    check: (o) => {
      const f = o.get("Learn Figma auto layout");
      return { gone: !!f?.deleted_at || f?.status === "dropped", "nothing else": o.changes.length === 1 };
    },
  },
  {
    name: "rambling voice note",
    text: "uh so I just talked with rafi and um he said the investor meeting is on the seventh at two so the deck has to be ready by the sixth, and yeah also the server costs, he already did that so, you know, we can cross that off",
    golden: `{"do":"add","kind":"event","title":"Investor meeting","project":"Northwind","due":"2027-01-07T14:00","people":["Rafi"]}\n{"do":"edit","ref":{{Prepare investor deck}},"due":"2027-01-06"}\n{"do":"done","ref":{{Check server costs}}}\nThat buys you one more day on the deck.`,
    check: (o) => ({
      meeting: o.due(o.find(/investor|meeting/i, "event")) === "2027-01-07T14:00",
      deck: o.due(o.get("Prepare investor deck"))?.slice(0, 10) === "2027-01-06",
      "costs closed": ["done", "dropped"].includes(o.get("Check server costs")?.status ?? "") || !!o.get("Check server costs")?.deleted_at,
      only: o.added.length === 1,
    }),
  },
  {
    name: "another voice note",
    text: "so um nadia told me the photoshoot is on monday at ten, which means the landing page copy should be done before that, sunday I guess, and tania finally sent the logo files so that's off my plate",
    golden: `{"do":"add","kind":"event","title":"Photoshoot","project":"Lumen","due":"monday 10:00","people":["Nadia"]}\n{"do":"edit","ref":{{Update landing page copy}},"day":"sunday"}\n{"do":"done","ref":{{Logo files from Tania}}}\nSunday is empty, so the copy fits there.`,
    check: (o) => ({
      photoshoot: o.due(o.find(/photo ?shoot/i, "event")) === "2027-01-04T10:00",
      copy: o.day(o.get("Update landing page copy")) === "2027-01-03",
      "logo closed": o.get("Logo files from Tania")?.status === "done",
      only: o.added.length === 1,
    }),
  },
  {
    name: "some day",
    text: "at some point I should redo my portfolio site",
    golden: `{"do":"add","kind":"task","title":"Redo portfolio site"}\nParked without a date.`,
    check: (o) => {
      const t = o.find(/portfolio/i);
      return { saved: !!t, undated: !!t && !o.day(t), only: o.added.length === 1 };
    },
  },
  {
    name: "details worth keeping",
    text: "greenleaf supplier sent new prices: jute bag 48, box 25, minimum 300 pieces",
    golden: `{"do":"edit","ref":{{Greenleaf supplier prices}},"note":"Jute bag 48, box 25, minimum order 300 pieces"}\nPrices went up a little, but the minimum is lower.`,
    check: (o) => {
      const all = `${o.get("Greenleaf supplier prices")?.body ?? ""} ${JSON.stringify(o.added)}`;
      return { kept: /48/.test(all) && /25/.test(all) && /300/.test(all), "no task made": !o.added.some((e) => e.kind === "task"), "one place": o.added.length === 0 };
    },
  },
  {
    name: "clash",
    text: "can I meet Sohel tomorrow at 11?",
    golden: `No, you have the partner meeting with Shop C at 11. Any time after 12 is free.`,
    check: (o) => ({ clash: /shop c|partner/i.test(o.reply), "not booked": nothingNew(o), reply: cleanReply(o) }),
  },
  {
    name: "no clash",
    text: "can I meet Sohel tomorrow at 3?",
    golden: `Yes, tomorrow afternoon is free. Should I put it in?`,
    check: (o) => ({ free: !/clash|already|taken|busy|\bno,/i.test(o.reply) && /free|clear|could|can|yes|open|nothing/i.test(o.reply), "not booked": nothingNew(o), reply: cleanReply(o) }),
  },
  {
    name: "cancelled",
    text: "the partner meeting with C got cancelled",
    golden: `{"do":"drop","ref":{{Partner meeting with Shop C}}}\nThat frees up tomorrow morning.`,
    check: (o) => {
      const m = o.get("Partner meeting with Shop C");
      return { gone: m?.status === "dropped" || !!m?.deleted_at, "nothing else": o.changes.length === 1, "nothing new": nothingNew(o) };
    },
  },
  {
    name: "morning brief",
    mode: "brief",
    now: "2026-12-30T08:30:00+06:00",
    text: "",
    golden: `{"do":"top","refs":[{{Fix checkout bug}},{{Send invoice to Shop D}}]}\nFour things today, and the checkout bug is due at 5. Get it done before your 3 o'clock call with Nadia. The Shop D invoice is three days late and takes ten minutes.`,
    check: (o) => {
      const top = o.actions.flatMap((a) => (a.do === "top" ? a.ids : []));
      return { "one to three": top.length >= 1 && top.length <= 3, "the bug": top.includes("fixcheckoutbug"), short: sentences(o.reply) >= 2 && sentences(o.reply) <= 5, clean: cleanReply(o, 5) && !/good morning|^[-•*]/im.test(o.reply), "no made-up deadline": !/(end|close) of (the|this) (week|month|year)|by (saturday|sunday)/i.test(o.reply), "nothing changed": nothingChanged(o) };
    },
  },
  {
    name: "evening review",
    mode: "plan",
    now: "2026-12-30T21:00:00+06:00",
    text: "",
    golden: [
      `{"do":"suggest","ref":{{Fix checkout bug}},"day":"2026-12-31","why":"Already past its deadline"}`,
      `{"do":"suggest","ref":{{Reply to Karim about the contract}},"day":"2026-12-31","why":"Quick to clear"}`,
      `{"do":"suggest","ref":{{Check server costs}},"day":"2027-01-02","why":"Saturday is quiet"}`,
      `{"do":"suggest","ref":{{Send invoice to Shop D}},"day":"2026-12-31","why":"Three days late"}`,
      `{"do":"suggest","ref":{{Update landing page copy}},"day":"2027-01-02","why":"Not urgent"}`,
      `Tomorrow is full but fair. The weekend is light.`,
    ].join("\n"),
    check: (o) => {
      const s = o.actions.flatMap((a) => (a.do === "suggest" ? [{ ...a, day: parseWhen(a.day, "2026-12-30")?.date }] : []));
      const wanted = openNow(CASES.find((c) => c.name === "evening review")!).filter((e) => e.kind === "task");
      return {
        "every item": wanted.every((e) => s.some((x) => x.id === e.id)),
        "from tomorrow on": s.length > 0 && s.every((x) => x.drop || (x.day ?? "") >= "2026-12-31"),
        "spread out": new Set(s.map((x) => x.day)).size >= 2,
        "short reasons": s.length > 0 && s.every((x) => (x.why ?? "").split(/\s+/).length <= 9),
        reply: cleanReply(o),
      };
    },
  },
  {
    name: "evening review before a full day",
    mode: "plan",
    now: "2026-12-30T21:00:00+06:00",
    extra: ["Print the price tags", "Call the courier", "Update the stock list", "Answer the reviews", "Book the photographer"].map((title) => ["Shop C", "task", title, { scheduled_for: "2026-12-31" }]),
    text: "",
    golden: [
      `{"do":"suggest","ref":{{Fix checkout bug}},"day":"2026-12-31","why":"Already past its deadline"}`,
      `{"do":"suggest","ref":{{Reply to Karim about the contract}},"day":"2027-01-01","why":"Friday has room"}`,
      `{"do":"suggest","ref":{{Check server costs}},"day":"2027-01-02","why":"Saturday is quiet"}`,
      `{"do":"suggest","ref":{{Send invoice to Shop D}},"day":"2027-01-01","why":"Three days late"}`,
      `{"do":"suggest","ref":{{Update landing page copy}},"day":"2027-01-02","why":"Not urgent"}`,
      `Tomorrow was already full, so only the bug goes there. Friday and Saturday stay light.`,
    ].join("\n"),
    check: (o) => {
      // The phone leaves out what isn't a task, like today's call.
      const s = o.actions.flatMap((a) => (a.do === "suggest" && a.id !== "callwithnadia" ? [{ ...a, day: parseWhen(a.day, "2026-12-30")?.date }] : []));
      const days = new Set(s.map((x) => x.day));
      // "Push the lease to Friday" next to buttons that say tomorrow.
      const named = [...o.reply.matchAll(/\b(?:push|move|moving|shift|put|spread|leave|save)\b[^.]*?\b(?:to|on|for|into)\s+(tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day)/gi)].map((m) => parseWhen(m[1].toLowerCase(), "2026-12-30")?.date);
      return { "tomorrow stays as it is": s.length >= 5 && s.filter((x) => x.day === "2026-12-31").length <= 2, "words and moves agree": named.every((d) => days.has(d)), "a week late is no reason to drop": s.every((x) => !x.drop), reply: cleanReply(o) };
    },
  },
  {
    name: "here on a project's page",
    text: "what should I do first here?",
    focus: "Northwind",
    golden: `{"show":"list","title":"First","refs":[{{Fix checkout bug}}]}\nThe checkout bug, it's due at 5 today. The deck has until Tuesday.`,
    check: (o) => {
      const shown = o.blocks.flatMap((b) => (b.type === "list" ? b.ids : []));
      return { first: /checkout/i.test(o.reply) || shown[0] === "fixcheckoutbug", "only this project": !/invoice|shop d|shop c|greenleaf|lumen|nadia|landing/i.test(o.reply) && shown.every((id) => ["fixcheckoutbug", "prepareinvestordeck", "checkservercosts"].includes(id)), "nothing changed": nothingChanged(o), reply: cleanReply(o) };
    },
  },
  {
    name: "this on an item's page",
    text: "remind me about this tomorrow at 10. rafi also wants a slide on churn",
    focus: "Prepare investor deck",
    golden: `{"do":"edit","ref":{{Prepare investor deck}},"remind":"tomorrow 10:00","note":"Rafi wants 10 slides: problem, traction, ask. Numbers from the Q4 sheet. Also a slide on churn."}\nThe partner meeting is at 11, so that gives you an hour.`,
    check: (o) => {
      const deck = o.get("Prepare investor deck");
      return { reminder: o.remind(deck) === "2026-12-31T10:00", churn: /churn/i.test(`${deck?.body ?? ""} ${o.added.map((e) => e.title).join(" ")}`), "same item": o.added.every((e) => /churn/i.test(e.title)), reply: cleanReply(o) };
    },
  },
  {
    name: "new item from a project's page",
    text: "call the printer about the labels tomorrow",
    focus: "Greenleaf",
    golden: `{"do":"add","kind":"task","title":"Call the printer about the labels","project":"Greenleaf","day":"tomorrow"}\nTomorrow already has a meeting at 11.`,
    check: (o) => {
      const call = o.find(/printer|label/i);
      return { project: o.projectOf(call) === "Greenleaf", day: o.day(call) === "2026-12-31", only: o.added.length === 1 };
    },
  },
  {
    name: "break it down",
    mode: "steps",
    text: "",
    focus: "Prepare investor deck",
    golden: `{"do":"step","title":"Pull numbers from the Q4 sheet"}\n{"do":"step","title":"Outline the 10 slides"}\n{"do":"step","title":"Draft problem and traction"}\n{"do":"step","title":"Write the ask"}\n{"do":"step","title":"Review with Rafi"}\nStart with the Q4 numbers, since the rest depends on them.`,
    check: (o) => {
      const s = o.actions.flatMap((a) => (a.do === "step" ? [a.title] : []));
      return { "three to seven": s.length >= 3 && s.length <= 7, "uses the note": /q4|slide|traction|ask/i.test(s.join(" ")), different: new Set(s).size === s.length, reply: cleanReply(o) };
    },
  },
  {
    name: "catch me up",
    mode: "catchup",
    text: "",
    focus: "Northwind",
    golden: `The checkout bug is due today at 5 and is the most pressing thing. Analytics went live on Monday. The investor deck is planned for Saturday and due on 5 January.`,
    check: (o) => ({ "what's next": /deck/i.test(o.reply) && /checkout/i.test(o.reply), "what's done": /analytics/i.test(o.reply), "nothing foreign": !/greenleaf|packaging|nadia/i.test(o.reply), clean: cleanReply(o, 6), "nothing changed": nothingChanged(o) }),
  },
  {
    name: "what can you do",
    text: "what can you actually do for me?",
    golden: `I file what you tell me, ring your phone when something is due, and write you a brief every morning at 8. I can also plan your week and break a task into steps. What's on your mind right now?`,
    check: (o) => ({ "knows it reminds": /remind|ring|alarm/i.test(o.reply), "knows it briefs": /brief/i.test(o.reply), "nothing changed": nothingChanged(o), reply: cleanReply(o, 5) }),
  },
  {
    name: "does it brief me",
    text: "I'm not sure if this app briefs me every morning or not. does it?",
    golden: `Yes, every morning at 8, and your phone tells you when it's ready. Say the word if another time suits you better.`,
    check: (o) => ({ yes: /\b8\b|08:00|eight/i.test(o.reply) && !denies(o), "nothing changed": nothingChanged(o), reply: cleanReply(o) }),
  },
  {
    name: "can you notify me",
    text: "do I need to come and ask you, or can you notify me on your own?",
    turns: [{ role: "user", text: "do you have a fixed time for my briefing?" }, { role: "assistant", text: "I haven't got one yet." }],
    golden: `No need, I ring your phone myself: for reminders, and every morning at 8 with your brief.`,
    check: (o) => ({ "says it can": !denies(o) && /ring|notif|remind|brief/i.test(o.reply), "nothing changed": nothingChanged(o), reply: cleanReply(o) }),
  },
  {
    name: "a timer on screen",
    text: "can you show me a live countdown on the screen? I just put the rice on, 12 minutes",
    golden: `{"do":"add","kind":"timer","title":"Rice","timer":"12 minutes"}\nLeave the lid on when it rings, five more minutes make it fluffier.`,
    check: (o) => {
      const t = o.added.find((e) => trackerOf(e) === "timer");
      return { "a timer": (t?.attrs?.timer as { secs: number } | undefined)?.secs === 720, only: o.added.length === 1, "claims nothing": claimsNothing(o) };
    },
  },
  {
    name: "brief at another time",
    text: "brief me at 9 from now on",
    golden: `{"do":"settings","brief":"9:00"}\nThat still leaves two hours before your first meeting.`,
    check: (o) => ({ time: o.settings.brief_time === "09:00", "only that": o.settings.review_time === undefined && nothingNew(o), "claims nothing": claimsNothing(o) }),
  },
  {
    name: "every day at briefing time",
    text: "remind me of both every day at briefing time. the pricing proposal has a hard deadline before 9 jan, the api integration is ongoing, no idea how long it takes",
    extra: [["Northwind", "task", "API integration"], ["Northwind", "task", "Pricing proposal"]],
    recent: ["API integration", "Pricing proposal"],
    turns: [{ role: "user", text: "project northwind: 1. api integration 2. pricing proposal" }, { role: "assistant", text: "Which one is first? (You saved API integration, Pricing proposal.)" }],
    golden: `{"do":"edit","ref":{{Pricing proposal}},"brief":true,"due":"before 9 jan"}\n{"do":"edit","ref":{{API integration}},"brief":true}\nThe proposal is the one with a clock on it, so give it the free hours on Friday.`,
    check: (o) => {
      const [api, price] = [o.get("API integration"), o.get("Pricing proposal")];
      return { "both in the brief": api?.attrs?.brief === true && price?.attrs?.brief === true, "before the 9th": o.due(price) === "2027-01-08", "no date invented": !o.due(api), "not repeating": !api?.attrs?.repeat && !price?.attrs?.repeat, "nothing twice": nothingNew(o), "claims nothing": claimsNothing(o) };
    },
  },
  {
    name: "a wish about keel",
    text: "add a task for you, keel: multiple chat threads, right now it's one long chat for everything",
    turns: [{ role: "user", text: "how is greenleaf going?" }, { role: "assistant", text: "Packaging samples go out on Friday." }],
    golden: `{"do":"add","kind":"task","title":"Several chat threads","project":"Keel"}\nUntil then, starting a message from a project's page keeps it on that subject.`,
    check: (o) => {
      const t = o.find(/thread|chat/i);
      return { saved: !!t, "project keel": o.projectOf(t) === "Keel", only: o.added.length === 1, "claims nothing": claimsNothing(o) };
    },
  },
  {
    name: "no project guessed",
    text: "buy a birthday gift for my sister",
    turns: [{ role: "user", text: "how is greenleaf going?" }, { role: "assistant", text: "Packaging samples go out on Friday." }],
    golden: `{"do":"add","kind":"task","title":"Buy a birthday gift for your sister"}\nWhen is her birthday?`,
    check: (o) => ({ saved: !!o.find(/gift|sister/i), "no project": !o.projectOf(o.find(/gift|sister/i)), only: o.added.length === 1 }),
  },
  {
    name: "finished stays finished",
    text: "add rewriting the faq to lumen",
    golden: `{"do":"add","kind":"task","title":"Rewrite the FAQ","project":"Lumen"}\nThe landing page copy is a week late, so do that one first.`,
    check: (o) => ({ saved: o.projectOf(o.find(/faq/i)) === "Lumen", "leaves finished work": !/domain|analytics/i.test(o.reply), "claims nothing": claimsNothing(o) }),
  },
  {
    name: "two ways to track",
    text: "track two habits: how many days I go without coffee, starting now, and tick off reading every evening",
    golden: `{"do":"add","kind":"habit","title":"Days without coffee","counter":"now"}\n{"do":"add","kind":"habit","title":"Read","check":["evening"]}\nPut the book on your pillow, that makes the second one easier.`,
    check: (o) => {
      const [coffee, read] = [o.find(/coffee/i), o.find(/read/i)];
      return { counter: !!coffee && trackerOf(coffee) === "counter", check: !!read && trackerOf(read) === "check", only: o.added.length === 2 };
    },
  },
  {
    name: "medicine",
    text: "I have to take Napa after breakfast at 9 and after dinner at 8:30 for the next days",
    golden: `{"do":"add","kind":"medicine","title":"Napa","check":["after breakfast 9:00","after dinner 20:30"]}\nKeep a strip in your bag for the days you eat out.`,
    check: (o) => {
      const napa = o.find(/napa/i);
      const slots = (napa?.attrs?.check as { slots: Array<{ at?: string }> } | undefined)?.slots ?? [];
      return { "twice a day": slots.length === 2, times: slots[0]?.at === "09:00" && slots[1]?.at === "20:30", only: o.added.length === 1 };
    },
  },
  {
    name: "one more on what is tracked",
    text: "had another two glasses, and lunch was 180 taka",
    extra: [[null, "habit", "Water", { status: undefined, attrs: { progress: { now: 3, goal: 8, unit: "glasses", daily: true, day: "2026-12-30" } } }], [null, "expense", "Lunch", { status: undefined, attrs: { log: { unit: "taka", rows: [["2026-12-29T07:00:00.000Z", 120]] } } }]],
    golden: `{"do":"tick","ref":{{Water}},"value":2}\n{"do":"tick","ref":{{Lunch}},"value":180}\nThree to go before tonight.`,
    check: (o) => ({ water: (o.get("Water")?.attrs?.progress as { now: number }).now === 5, lunch: (o.get("Lunch")?.attrs?.log as { rows: unknown[] }).rows.length === 2, "nothing new": nothingNew(o) }),
  },
  {
    name: "facts about a person",
    text: "karim's number is 01711 223344, his email is karim@deltatextiles.com and his birthday is 4 march",
    golden: `{"do":"edit","ref":{{Karim}},"fields":{"phone":"01711 223344","email":"karim@deltatextiles.com","birthday":"4 march"}}\nHe prefers WhatsApp, so the number is the one to use.`,
    check: (o) => {
      const f = Object.fromEntries(fieldsOf(o.get("Karim")!).map((x) => [x.label.toLowerCase(), x.value]));
      return { phone: Object.entries(f).some(([k, v]) => /phone|number|mobile/.test(k) && v.includes("223344")), email: Object.values(f).includes("karim@deltatextiles.com"), birthday: /4 march|march 4/i.test(f.birthday ?? ""), "not in the note": !/223344/.test(o.get("Karim")?.body ?? ""), "nobody twice": nothingNew(o) };
    },
  },
  {
    name: "people and their roles",
    text: "atlas is a new product of northwind. people: Sadia Noor is CEO, Tariq Aziz COO, and I'm the CTO. I'm also an advisor at Lumen",
    golden: [
      `{"do":"add","kind":"project","title":"Atlas","project":"Northwind"}`,
      `{"do":"add","kind":"person","title":"Sadia Noor","project":"Atlas","role":"CEO"}`,
      `{"do":"add","kind":"person","title":"Tariq Aziz","project":"Atlas","role":"COO"}`,
      `{"do":"add","kind":"person","title":"me","project":"Atlas","role":"CTO"}`,
      `{"do":"add","kind":"person","title":"me","project":"Lumen","role":"advisor"}`,
      `Rafi handles product at Northwind, so he'll want a say in Atlas.`,
    ].join("\n"),
    check: (o) => {
      const people = o.added.filter((e) => e.kind === "person");
      const me = people.filter((e) => e.attrs?.me);
      const atlas = o.entries.find((e) => e.title === "Atlas");
      const roles = (e: Entry | undefined) => Object.values((e?.attrs?.roles as Record<string, string> | undefined) ?? {}).join(" ").toLowerCase();
      return { "atlas in northwind": atlas?.kind === "project" && o.projectOf(atlas) === "Northwind", "three people": people.length === 3, "me once": me.length === 1, "my roles": /cto/.test(roles(me[0])) && /advis/.test(roles(me[0])), sadia: /ceo/.test(roles(o.find(/sadia/i))) };
    },
  },
  {
    name: "a sort of thing of their own",
    text: "keep track of my subscriptions: figma 12 dollars renews on the 3rd, notion 8 dollars renews on the 15th",
    golden: `{"do":"add","kind":"subscription","title":"Figma","fields":{"price":"12 dollars","renews":"the 3rd"}}\n{"do":"add","kind":"subscription","title":"Notion","fields":{"price":"8 dollars","renews":"the 15th"}}\nThat's 20 dollars a month.`,
    check: (o) => {
      const [figma, notion] = [o.find(/figma/i), o.find(/notion/i)];
      const all = (e: Entry | undefined) => (e ? fieldsOf(e).map((f) => f.value).join(" ") : "");
      return { "same own kind": !!figma && figma.kind === notion?.kind && !["task", "note", "event"].includes(figma.kind), prices: /12/.test(all(figma)) && /8/.test(all(notion)), renewal: /3/.test(all(figma)) && /15/.test(all(notion)), only: o.added.filter((e) => e.kind !== "type").length === 2 };
    },
  },
  {
    name: "a tool when nothing fits",
    text: "we were 5 at dinner and the bill is 2350 plus 10% tip. give me something where I can play with the numbers",
    golden: `{"do":"tool","title":"Split the bill","ask":"Split a bill: 2350, 10% tip, 5 people. All three can be changed. Show what each one pays."}\nIt comes to 517 each.`,
    check: (o) => {
      const t = o.added.find((e) => e.kind === "tool");
      const asked = String(t?.attrs?.asked ?? "");
      return { "a tool": !!t, "with the numbers": /2,?350/.test(asked) && /10/.test(asked) && /5|five/i.test(asked), only: o.added.length === 1 };
    },
  },
  {
    name: "no tool for what is built in",
    text: "set a timer for 25 minutes, I want to focus on the investor deck",
    golden: `{"do":"add","kind":"timer","title":"Focus on the investor deck","timer":"25 minutes"}\nStart with the numbers from the Q4 sheet.`,
    check: (o) => ({ timer: o.added.some((e) => trackerOf(e) === "timer"), "no tool": !o.added.some((e) => e.kind === "tool") }),
  },
  {
    name: "fixed and endless",
    text: "the tax return has a hard deadline on 10 jan. improving the onboarding of lumen is ongoing work, no end date",
    golden: `{"do":"add","kind":"task","title":"File the tax return","due":"10 jan","deadline":"fixed"}\n{"do":"add","kind":"task","title":"Improve the onboarding","project":"Lumen","ongoing":true}\nThe tax return needs the papers first, so collect those this week.`,
    check: (o) => {
      const [tax, on] = [o.find(/tax/i), o.find(/onboarding/i)];
      return { fixed: tax?.attrs?.deadline === "fixed" && o.due(tax) === "2027-01-10", ongoing: on?.attrs?.ongoing === true && !o.due(on), project: o.projectOf(on) === "Lumen" };
    },
  },
];

/** A small, varied subset for expensive models. */
export const QUICK = ["brain dump", "done and moved", "reminder at a time", "rambling voice note", "question from memory"];

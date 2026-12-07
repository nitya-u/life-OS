import { CallMe } from "./CallMe";

export const metadata = { title: "Call me · Haven" };

/** Opening this page asks Martha to ring Nitya's phone (also the app icon's long-press "Call me" shortcut). */
export default function CallMePage() {
  return <CallMe />;
}

import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Terms of Service · Haven" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated="6 December 2026">
      <p>
        Haven is a private personal assistant application owned and operated by Nitya Umat for her own use. It is not a
        public service, and access is limited to its owner.
      </p>
      <h2>Use</h2>
      <p>
        Only the owner may sign in. Any other attempt to access Haven is not permitted. The owner connects their own
        accounts and is responsible for the actions Haven takes on their behalf, all of which they authorise.
      </p>
      <h2>Third-party services</h2>
      <p>
        Haven connects to services such as Google, Microsoft, Slack and others through their official APIs, and their own
        terms continue to apply.
      </p>
      <h2>No warranty</h2>
      <p>Haven is provided as is, without warranties of any kind, for personal use.</p>
      <h2>Changes</h2>
      <p>These terms may be updated at any time; the date above shows the latest version.</p>
      <h2>Contact</h2>
      <p>nitya@ved.us</p>
    </LegalPage>
  );
}

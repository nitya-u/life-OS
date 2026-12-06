import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Privacy Policy · Haven" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="6 December 2026">
      <p>
        Haven is a private, personal assistant application built for and used only by its owner, Nitya Umat. It is not
        offered to the public and has no other users. This policy explains what data Haven accesses and how it is handled.
      </p>
      <h2>Data Haven accesses</h2>
      <p>With the owner&apos;s explicit permission, given through Google&apos;s and Microsoft&apos;s sign-in screens, Haven can access:</p>
      <ul>
        <li>Email (Gmail and Outlook): to read messages, identify tasks, draft replies and send emails the owner approves.</li>
        <li>Calendars: to read events and create or move events.</li>
        <li>Google Drive, Docs, Sheets and Slides: to read files the owner places there and to edit documents on request.</li>
        <li>Contacts and Google Tasks: to recognise people and keep tasks in sync.</li>
      </ul>
      <h2>How data is used</h2>
      <p>
        Data is used only to provide Haven&apos;s features to its owner: capturing tasks, organising schedules, searching past
        information and drafting messages. Data is never sold, shared for advertising, or used to build profiles for anyone
        else. Content may be processed by Anthropic&apos;s Claude API to understand and summarise it; Anthropic does not use
        API data to train its models.
      </p>
      <h2>Storage and security</h2>
      <p>
        Data is stored in a private database (Supabase, Mumbai region) accessible only to the owner. Sign-in tokens are
        encrypted at rest. Government ID numbers, insurance policy numbers and passwords are deliberately not stored.
      </p>
      <h2>Google user data</h2>
      <p>
        Haven&apos;s use and transfer of information received from Google APIs adheres to the{" "}
        <a className="underline" href="https://developers.google.com/terms/api-services-user-data-policy">
          Google API Services User Data Policy
        </a>
        , including the Limited Use requirements.
      </p>
      <h2>Retention and deletion</h2>
      <p>
        The owner can disconnect any account at any time from Haven&apos;s settings or from their Google or Microsoft account
        permissions, and can delete stored data on request.
      </p>
      <h2>Contact</h2>
      <p>Questions about this policy: nitya@ved.us</p>
    </LegalPage>
  );
}

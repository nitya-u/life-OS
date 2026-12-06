import { PageHeader } from "@/components/ui/Page";
import { Vault } from "@/components/settings/Vault";

export default function VaultPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Vault" sub="Encrypted. Numbers and scans open only after Face ID, and never leave Haven for Notion, ClickUp or Slack." />
      <Vault />
    </div>
  );
}

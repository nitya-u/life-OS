import { PageHeader } from "@/components/ui/Page";
import { Vault } from "@/components/settings/Vault";

export default function VaultPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Documents" sub="Kept in your Notion Documents database. Numbers show here only after Face ID. Passwords stay in Apple Passwords." />
      <Vault />
    </div>
  );
}

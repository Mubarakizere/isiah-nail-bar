import SanctuaryLoader from "@/components/ui/SanctuaryLoader";

export default function AdminLoading() {
  return (
    <SanctuaryLoader
      variant="section"
      tone="admin"
      eyebrow="Admin Sanctuary Console"
      title="Loading workspace"
      subtitle="Preparing live salon records…"
    />
  );
}

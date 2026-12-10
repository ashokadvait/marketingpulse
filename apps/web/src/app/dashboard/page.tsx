import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { DashboardClient } from "@/components/dashboard-client";
import { auth } from "@/lib/auth";
import { getServices } from "@/lib/services";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session?.user) {
    redirect("/login");
  }

  const { organizations: orgService, integrations } = getServices();
  const organizations = await orgService.listForUser(session.user.id);

  if (organizations.length > 0) {
    await integrations.syncFromUserGoogleAccount(
      session.user.id,
      organizations.map((o) => o.id),
    );
  }

  return (
    <DashboardClient
      user={{
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
      }}
      initialOrganizations={organizations.map((org) => ({
        id: org.id,
        name: org.name,
        slug: org.slug,
        role: org.role,
      }))}
    />
  );
}

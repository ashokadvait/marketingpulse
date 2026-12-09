import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@marketingpulse/database";
import { OrganizationService } from "@marketingpulse/domain";
import { DashboardClient } from "@/components/dashboard-client";
import { auth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session?.user) {
    redirect("/login");
  }

  const orgService = new OrganizationService(prisma);
  const organizations = await orgService.listForUser(session.user.id);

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

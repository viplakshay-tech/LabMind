import type { Metadata } from "next";
import ResearchInvitationAcceptance from "@/components/research/ResearchInvitationAcceptance";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
  referrer: "no-referrer",
};

type PageProps = {
  searchParams: Promise<{
    token?: string | string[];
  }>;
};

export default async function ResearchInvitationPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const token = Array.isArray(params.token) ? params.token[0] ?? "" : params.token ?? "";
  return <ResearchInvitationAcceptance token={token} />;
}

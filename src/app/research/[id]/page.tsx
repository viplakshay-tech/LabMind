import ResearchProjectDetail from "@/components/research/ResearchProjectDetail";

type PageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function ResearchProjectPage({ params }: PageProps) {
  const { id } = await params;
  return <ResearchProjectDetail projectId={id} />;
}

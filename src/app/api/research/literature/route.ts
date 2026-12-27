type CrossrefAuthor = {
  given?: string;
  family?: string;
  name?: string;
};

type CrossrefDate = {
  "date-parts"?: number[][];
};

type CrossrefItem = {
  DOI?: string;
  title?: string[];
  author?: CrossrefAuthor[];
  published?: CrossrefDate;
  "published-print"?: CrossrefDate;
  "published-online"?: CrossrefDate;
  URL?: string;
  "container-title"?: string[];
  publisher?: string;
  type?: string;
  abstract?: string;
};

type CrossrefResponse = {
  message?: {
    items?: CrossrefItem[];
  };
};

function getPublicationYear(item: CrossrefItem): number | undefined {
  const date =
    item.published ??
    item["published-print"] ??
    item["published-online"];
  const year = date?.["date-parts"]?.[0]?.[0];

  return typeof year === "number" && year >= 1400 && year <= 2200
    ? year
    : undefined;
}

function cleanAbstract(value: string | undefined): string | undefined {
  if (!value) return undefined;

  const cleaned = value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned ? cleaned.slice(0, 2400) : undefined;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = (url.searchParams.get("q") ?? "").trim();

  if (query.length < 3) {
    return Response.json(
      { error: "Enter at least three characters to search the literature." },
      { status: 400 },
    );
  }

  if (query.length > 200) {
    return Response.json(
      { error: "Search terms must be 200 characters or fewer." },
      { status: 400 },
    );
  }

  const params = new URLSearchParams({
    "query.bibliographic": query,
    rows: "8",
    select:
      "DOI,title,author,published,published-print,published-online,URL,container-title,publisher,type,abstract",
  });

  try {
    const response = await fetch(
      `https://api.crossref.org/works?${params.toString()}`,
      {
        headers: {
          Accept: "application/json",
          "User-Agent":
            "LabMind/0.1 (https://github.com/viplakshay-tech/LabMind)",
        },
        signal: AbortSignal.timeout(12000),
        next: { revalidate: 1800 },
      },
    );

    if (!response.ok) {
      return Response.json(
        { error: "The literature metadata provider returned an error." },
        { status: 502 },
      );
    }

    const payload = (await response.json()) as CrossrefResponse;
    const items = (payload.message?.items ?? []).map((item) => {
      const doi = item.DOI?.trim();
      const title = item.title?.[0]?.trim() || "Untitled publication";
      const sourceUrl = doi
        ? `https://doi.org/${encodeURIComponent(doi)}`
        : item.URL;

      return {
        doi,
        title,
        authors: (item.author ?? [])
          .map((author) =>
            author.name?.trim() ||
            [author.given, author.family].filter(Boolean).join(" ").trim(),
          )
          .filter(Boolean)
          .slice(0, 20),
        year: getPublicationYear(item),
        journal: item["container-title"]?.[0],
        publisher: item.publisher,
        type: item.type,
        sourceUrl,
        abstract: cleanAbstract(item.abstract),
      };
    });

    return Response.json(
      {
        provider: "Crossref",
        metadataOnly: true,
        query,
        items,
      },
      {
        headers: {
          "Cache-Control": "private, max-age=300",
        },
      },
    );
  } catch {
    return Response.json(
      {
        error:
          "Literature discovery is temporarily unavailable. Try again or add the reference manually.",
      },
      { status: 502 },
    );
  }
}

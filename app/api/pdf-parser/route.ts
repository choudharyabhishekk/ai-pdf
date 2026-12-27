import { NextResponse } from "next/server";
import { NextRequest } from "next/server";
import { WebPDFLoader } from "@langchain/community/document_loaders/web/pdf";
import { RecursiveCharacterTextSplitter } from "langchain/text_splitter";

export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    // get PDF file URL
    const requestUrl = req.url;
    const { searchParams } = new URL(requestUrl);
    const pdfUrl = searchParams.get("pdfUrl");
    if (!pdfUrl) {
      throw new Error("PDF URL is missing");
    }
    console.log(pdfUrl);

    // Load PDF file
    const response: Response = await fetch(pdfUrl);
    const data: Blob = await response.blob();

    // WebPDFLoader returns one document per page (splitPages defaults to true)
    // with metadata.loc.pageNumber. Keep pages separate so chunks never run
    // across page boundaries and every chunk knows its page for citations.
    const loader = new WebPDFLoader(data, { splitPages: true });
    const pages = await loader.load();

    const splitter = new RecursiveCharacterTextSplitter({
      chunkSize: 800,
      chunkOverlap: 150,
    });

    const chunks: { text: string; page: number }[] = [];
    for (const pageDoc of pages) {
      const text = pageDoc.pageContent.trim();
      if (!text) continue;
      const page: number = pageDoc.metadata?.loc?.pageNumber ?? 0;
      const pieces = await splitter.splitText(text);
      for (const piece of pieces) {
        chunks.push({ text: piece, page });
      }
    }

    // return the result
    return NextResponse.json({ result: chunks });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to process the PDF file", details: error },
      { status: 500 }
    );
  }
}
import type { Metadata } from "next";
import { PhotoSearchResults } from "@/features/image-search/components/PhotoSearchResults";

// Static shell; the search runs in the browser with the photo kept in this tab.
export const metadata: Metadata = {
  title: "Search by photo",
  robots: { index: false }
};

export default function PhotoSearchPage() {
  return <PhotoSearchResults />;
}

import Link from "next/link";

export default function NotFound() {
  return (
    <section className="findings-empty">
      <h1>Page not found</h1>
      <p>That page does not exist, or it is not available for this brand.</p>
      <Link href="/">Go to the overview &rarr;</Link>
    </section>
  );
}

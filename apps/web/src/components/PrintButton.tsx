"use client";

// The browser's own print dialog saves the page as a PDF; the print rules in globals.css strip the app chrome.
export function PrintButton() {
  return <button type="button" className="findings-button overview-button-quiet print-hide" onClick={() => window.print()}>Print or save as PDF</button>;
}

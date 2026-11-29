import "./globals.css";

export const metadata = { title: "FlagKit Starter", icons: { icon: "/flag.svg" } };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

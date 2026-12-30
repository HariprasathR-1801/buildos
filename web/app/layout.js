import { Inter, Noto_Sans_Tamil } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const notoTamil = Noto_Sans_Tamil({
  subsets: ["tamil"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-tamil",
  display: "swap",
});

export const metadata = {
  title: "BuildOS — Construction Project Management",
  description:
    "Keep promises made to clients on timeline, cost, and quality. Built for Builders, Engineers, and Clients in English and Tamil.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${inter.variable} ${notoTamil.variable}`}>
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}

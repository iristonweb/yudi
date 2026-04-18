import { Link } from "wouter";
import Layout from "@/components/layout";

export default function NotFound() {
  return (
    <Layout>
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center gap-4">
        <p className="text-8xl font-bold font-mono text-primary/20">404</p>
        <h1 className="text-xl font-bold tracking-tight">Страница не найдена</h1>
        <p className="text-sm font-mono text-muted-foreground max-w-sm">
          Этот скин уже был продан или URL устарел.
        </p>
        <Link href="/">
          <button className="mt-2 text-sm font-mono bg-primary text-primary-foreground px-4 py-2 rounded hover:opacity-90 transition-opacity">
            На маркет
          </button>
        </Link>
      </div>
    </Layout>
  );
}

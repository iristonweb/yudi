import { Link } from "wouter";
import { motion } from "framer-motion";
import Layout from "@/components/layout";
import { useI18n } from "@/lib/i18n";

export default function NotFound() {
  const { t } = useI18n();
  return (
    <Layout>
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45 }}
        className="flex flex-col items-center justify-center min-h-[60vh] text-center gap-4"
      >
        <p className="text-8xl font-bold font-mono text-primary/20 gradient-text">
          404
        </p>
        <h1 className="text-xl font-bold tracking-tight">
          {t("Страница не найдена")}
        </h1>
        <p className="text-sm font-mono text-muted-foreground max-w-sm">
          {t("Этот скин уже был продан или URL устарел.")}
        </p>
        <Link href="/">
          <button className="mt-2 text-sm font-mono bg-primary text-primary-foreground px-4 py-2 rounded cta-glow">
            {t("На маркет")}
          </button>
        </Link>
      </motion.div>
    </Layout>
  );
}

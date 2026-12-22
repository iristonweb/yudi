import { useEffect } from "react";
import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuthInit } from "@/lib/auth";
import { LanguageProvider } from "@/lib/i18n";
import { AppErrorBoundary } from "@/components/app-error-boundary";

import NotFound from "@/pages/not-found";
import Home from "@/pages/home";
import InventoryPage from "@/pages/inventory";
import Trades from "@/pages/trades";
import TradeDetail from "@/pages/trade-detail";
import ItemDetail from "@/pages/item-detail";
import Withdrawals from "@/pages/withdrawals";
import Pricing from "@/pages/pricing";
import Profile from "@/pages/profile";
import Auth from "@/pages/auth";
import WalletPage from "@/pages/wallet";
import SellerPage from "@/pages/seller";
import AdminPage from "@/pages/admin";
import SupportPage from "@/pages/support";
import NotificationsPage from "@/pages/notifications";
import LegalPage from "@/pages/legal";
import CabinetPage from "@/pages/cabinet";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/inventory" component={InventoryPage} />
      <Route path="/items/:itemId" component={ItemDetail} />
      <Route path="/trades" component={Trades} />
      <Route path="/trades/:tradeId" component={TradeDetail} />
      <Route path="/withdrawals" component={Withdrawals} />
      <Route path="/pricing" component={Pricing} />
      <Route path="/wallet" component={WalletPage} />
      <Route path="/seller" component={SellerPage} />
      <Route path="/cabinet" component={CabinetPage} />
      <Route path="/admin" component={AdminPage} />
      <Route path="/support" component={SupportPage} />
      <Route path="/notifications" component={NotificationsPage} />
      <Route path="/legal" component={LegalPage} />
      <Route path="/profile" component={Profile} />
      <Route path="/auth" component={Auth} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  useAuthInit();

  useEffect(() => {
    document.documentElement.classList.add("dark");
  }, []);

  return (
    <AppErrorBoundary>
      <LanguageProvider>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
              <Router />
            </WouterRouter>
            <Toaster />
          </TooltipProvider>
        </QueryClientProvider>
      </LanguageProvider>
    </AppErrorBoundary>
  );
}

export default App;

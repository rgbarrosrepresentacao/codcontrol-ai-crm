'use client'
import { useState } from 'react'
import { ArrowRight, Loader2 } from 'lucide-react'
import { checkoutLink } from '@/lib/offers'

export function CheckoutButton({
    priceId,
    kiwifyUrl,
    isPopular,
    label,
    affiliateId,
    buyerEmail,
    buyerName,
}: {
    priceId: string | null;
    kiwifyUrl?: string | null;
    isPopular: boolean;
    label: string;
    affiliateId?: string | null;
    buyerEmail?: string | null;
    buyerName?: string | null;
}) {
    const [loading, setLoading] = useState(false)

    const handleCheckout = async () => {
        if (kiwifyUrl) {
            setLoading(true)
            
            // Afiliado + e-mail e nome da conta já preenchidos na Kiwify
            window.location.href = checkoutLink(kiwifyUrl, { affiliateId, email: buyerEmail, name: buyerName })
            return
        }

        // Fallback: plano sem link configurado
        alert('Para assinar ou fazer upgrade, entre em contato com nosso suporte.')
    }

    if (!kiwifyUrl) {
        return (
            <button
                disabled
                className="w-full font-semibold py-3 rounded-xl text-sm border border-border text-muted-foreground opacity-70 cursor-not-allowed"
            >
                Pagamento disponível em breve
            </button>
        )
    }

    return (
        <button
            onClick={handleCheckout}
            disabled={loading}
            className={`w-full font-semibold py-3 rounded-xl transition-all flex items-center justify-center gap-2 text-sm disabled:opacity-60 ${isPopular ? 'gradient-primary text-white hover:opacity-90' : 'border border-border hover:bg-secondary text-foreground'}`}
        >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
            {loading ? 'Redirecionando...' : label}
        </button>
    )
}

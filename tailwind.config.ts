import type { Config } from 'tailwindcss'

const config: Config = {
    content: [
        './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
        './src/components/**/*.{js,ts,jsx,tsx,mdx}',
        './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    ],
    darkMode: 'class',
    theme: {
        extend: {
            fontFamily: {
                sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
            },
            colors: {
                background: 'hsl(var(--background))',
                foreground: 'hsl(var(--foreground))',
                surface: 'hsl(var(--surface))',
                card: 'hsl(var(--card))',
                'card-foreground': 'hsl(var(--card-foreground))',
                border: 'hsl(var(--border))',
                input: 'hsl(var(--input))',
                primary: {
                    DEFAULT: 'hsl(var(--primary))',
                    dark: 'hsl(var(--primary-dark))',
                    foreground: 'hsl(var(--primary-foreground))',
                },
                secondary: 'hsl(var(--secondary))',
                muted: 'hsl(var(--muted))',
                'muted-foreground': 'hsl(var(--muted-foreground))',
                accent: 'hsl(var(--accent))',
                destructive: 'hsl(var(--destructive))',
                sidebar: {
                    DEFAULT: 'hsl(var(--sidebar))',
                    border: 'hsl(var(--sidebar-border))',
                    foreground: 'hsl(var(--sidebar-foreground))',
                },
                success: 'hsl(var(--success))',
                info: 'hsl(var(--info))',
                purple: 'hsl(var(--purple))',
                warning: 'hsl(var(--warning))',
                danger: 'hsl(var(--danger))',
                'surface-muted': 'hsl(var(--surface-muted))',
                /* Tema Copa temporário */
                'copa-green': 'hsl(var(--copa-green))',
                'copa-yellow': 'hsl(var(--copa-yellow))',
                'copa-blue': 'hsl(var(--copa-blue))',
            },
            borderRadius: {
                xl: '1rem',
                lg: 'var(--radius)',
                md: 'calc(var(--radius) - 2px)',
                sm: 'calc(var(--radius) - 4px)',
            },
            boxShadow: {
                soft: '0 2px 10px rgba(16, 24, 40, 0.04), 0 1px 3px rgba(16, 24, 40, 0.02)',
                card: '0 4px 20px -2px rgba(16, 24, 40, 0.05)',
                hover: '0 10px 25px -5px rgba(16, 24, 40, 0.08)',
            },
        },
    },
    plugins: [],
}

export default config

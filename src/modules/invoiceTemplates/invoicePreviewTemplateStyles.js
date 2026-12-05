export const INVOICE_PREVIEW_TEMPLATE_STYLES = `
            .invoice-header-band {
              color: var(--invoice-accent-text);
              background: linear-gradient(135deg, var(--invoice-green), var(--invoice-accent-dark));
            }

            th {
              color: var(--invoice-accent-text);
            }

            .invoice-shell.template-modern .invoice-header-band {
              position: relative;
              overflow: hidden;
              border-bottom: 5px solid var(--invoice-green);
              color: #fff;
              background: linear-gradient(135deg, #0f172a, #334155);
            }

            .invoice-shell.template-modern .invoice-header-band::before {
              position: absolute;
              inset: 0 auto 0 0;
              width: 5px;
              background: var(--invoice-green);
              content: '';
            }

            .invoice-shell.template-modern th {
              color: var(--invoice-accent-text);
            }

            .invoice-shell.template-minimal .invoice-header-band {
              border-top: 4px solid var(--invoice-green);
              border-bottom: 1px solid var(--invoice-border);
              color: var(--invoice-dark);
              background: #fff;
            }

            .invoice-shell.template-minimal .invoice-header-band h1,
            .invoice-shell.template-minimal .brand-meta {
              color: var(--invoice-dark);
              opacity: 1;
            }

            .invoice-shell.template-minimal .invoice-summary {
              border-color: var(--invoice-border);
              color: var(--invoice-dark);
              background: var(--invoice-soft);
            }

            .invoice-shell.template-minimal th {
              border-bottom: 2px solid var(--invoice-green);
              color: var(--invoice-dark);
              background: #fff;
            }

            .invoice-shell.template-minimal .grand,
            .invoice-shell.template-minimal .summary-row.total {
              color: var(--invoice-green);
            }
`;

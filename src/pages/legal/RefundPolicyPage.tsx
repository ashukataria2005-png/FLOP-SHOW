import React from 'react';
import { LegalPageLayout } from './LegalPageLayout';
import { useApp } from '../../context/AppContext';

interface RefundPolicyPageProps {
  onNavigate: (tab: string, param?: string) => void;
}

export const RefundPolicyPage: React.FC<RefundPolicyPageProps> = ({ onNavigate }) => {
  const { supportEmail } = useApp();

  return (
    <LegalPageLayout
      title="Cancellation & Refund Policy"
      subtitle="Clear digital goods policy for Flopshow Subscriptions, Watch Passes, and Wallet Credits"
      activePath="/refund-policy"
      onNavigate={onNavigate}
    >
      <section style={{ marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          1. Instant Digital Delivery
        </h2>
        <p style={{ margin: 0 }}>
          All products offered on <strong>Flopshow</strong>—including VIP Subscriptions, Short-Term Watch Passes,
          Single-Title Unlocks, and Wallet Credits—are <strong>digital goods</strong> delivered and activated
          immediately upon successful payment confirmation.
        </p>
      </section>

      <section style={{ marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          2. Subscription Cancellation
        </h2>
        <p style={{ margin: 0 }}>
          You may cancel an active subscription at any time prior to the next billing cycle to stop future renewals.
          Upon cancellation, you will continue to retain access to your active plan benefits until the end of your
          current paid billing period.
        </p>
      </section>

      <section style={{ marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          3. Refund Eligibility &amp; Processing Timeline (5–7 Business Days)
        </h2>
        <p style={{ margin: '0 0 10px' }}>
          Because digital access is provisioned instantly, completed digital purchases are generally non-refundable once
          activated. However, a full refund will be issued in the following verified cases:
        </p>
        <ul style={{ margin: '0 0 10px', paddingLeft: '20px' }}>
          <li>
            <strong>Duplicate Payment:</strong> If you were charged more than once for the same order/plan.
          </li>
          <li>
            <strong>Failed Activation After Debit:</strong> If funds were debited from your bank/UPI/card but your
            subscription, Watch Pass, or wallet balance was not activated.
          </li>
          <li>
            <strong>Verified Technical Billing Error:</strong> Any verified system billing discrepancy.
          </li>
        </ul>
        <p style={{ margin: 0 }}>
          Approved refunds are processed within <strong>5–7 business days</strong> back to your{' '}
          <strong>original payment method</strong> (UPI, card, or bank account).
        </p>
      </section>

      <section>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          4. How to Request a Refund
        </h2>
        <p style={{ margin: 0 }}>
          Please email{' '}
          <a
            href={`mailto:${supportEmail || 'support@flopshow.tv'}`}
            style={{ color: '#F5A623', fontWeight: 600, textDecoration: 'none' }}
          >
            {supportEmail || 'support@flopshow.tv'}
          </a>{' '}
          within 7 days of the transaction with your registered email/phone, payment reference/UTR ID, and a brief
          description of the issue.
        </p>
      </section>
    </LegalPageLayout>
  );
};

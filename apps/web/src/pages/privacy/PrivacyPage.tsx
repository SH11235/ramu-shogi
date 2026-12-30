import { cn } from "@shogi/design-system";
import { t, tRich } from "@shogi/i18n";
import type { ReactElement } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading, SECTION_TITLE_CLASS } from "../../components/PageHeading";

function PolicySection({
    title,
    children,
}: {
    title: string;
    children: ReactElement | ReactElement[];
}) {
    return (
        <section className="flex flex-col gap-2">
            <h2 className={cn(SECTION_TITLE_CLASS, "mb-1")}>{title}</h2>
            <div className="text-sm leading-relaxed text-wafuu-sumi">{children}</div>
        </section>
    );
}

export default function PrivacyPage(): ReactElement {
    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.privacy.label"), hideOnMobile: true },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer width="narrow">
                <PageHeading
                    title={t("seo.privacy.label")}
                    description={t("privacy.policy.updatedDate")}
                />

                <div className="flex flex-col gap-8">
                    <PolicySection title={t("privacy.policy.introductionHeading")}>
                        <p>{t("privacy.policy.introduction")}</p>
                    </PolicySection>

                    <PolicySection title={t("privacy.policy.informationHeading")}>
                        <p>{t("privacy.policy.googleSignIn")}</p>
                        <ul className="mt-2 list-inside list-disc space-y-1">
                            <li>{t("privacy.policy.emailItem")}</li>
                            <li>{t("privacy.policy.emailVerifiedItem")}</li>
                            <li>{t("privacy.policy.googleIdItem")}</li>
                        </ul>
                        <p className="mt-2">{t("privacy.policy.displayNameCollection")}</p>
                        <p className="mt-2">{t("privacy.policy.displayNameSharing")}</p>
                        <p className="mt-2">{t("privacy.policy.additionalInformation")}</p>
                        <ul className="mt-2 list-inside list-disc space-y-1">
                            <li>{t("privacy.policy.storedDataItem")}</li>
                            <li>{t("privacy.policy.loginDataItem")}</li>
                            <li>{t("privacy.policy.trafficDataItem")}</li>
                            <li>{t("privacy.policy.usageDataItem")}</li>
                        </ul>
                    </PolicySection>

                    <PolicySection title={t("privacy.policy.purposesHeading")}>
                        <p>{t("privacy.policy.purposesIntro")}</p>
                        <ul className="mt-2 list-inside list-disc space-y-1">
                            <li>{t("privacy.policy.authenticationPurpose")}</li>
                            <li>{t("privacy.policy.verifiedEmailPurpose")}</li>
                            <li>{t("privacy.policy.linkRecordsPurpose")}</li>
                            <li>{t("privacy.policy.syncDataPurpose")}</li>
                            <li>{t("privacy.policy.serviceProtectionPurpose")}</li>
                            <li>{t("privacy.policy.usageAnalysisPurpose")}</li>
                        </ul>
                        <p className="mt-2">{t("privacy.policy.emailUse")}</p>
                    </PolicySection>

                    <PolicySection title={t("privacy.policy.thirdPartiesHeading")}>
                        <p>{t("privacy.policy.thirdParties")}</p>
                    </PolicySection>

                    <PolicySection title={t("privacy.policy.dataManagementHeading")}>
                        <p>{t("privacy.policy.dataManagement")}</p>
                    </PolicySection>

                    <PolicySection title={t("privacy.policy.googleHeading")}>
                        <p>
                            {tRich("privacy.policy.google", {
                                googleLink: (chunks) => (
                                    <a
                                        key="googleLink"
                                        href="https://policies.google.com/privacy"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light"
                                    >
                                        {chunks}
                                    </a>
                                ),
                            })}
                        </p>
                    </PolicySection>

                    <PolicySection title={t("privacy.policy.cloudflareHeading")}>
                        <p>
                            {tRich("privacy.policy.cloudflare", {
                                cloudflareLink: (chunks) => (
                                    <a
                                        key="cloudflareLink"
                                        href="https://www.cloudflare.com/privacypolicy/"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light"
                                    >
                                        {chunks}
                                    </a>
                                ),
                            })}
                        </p>
                        <p className="mt-2">{t("privacy.policy.turnstile")}</p>
                        <p className="mt-2">{t("privacy.policy.usageIntro")}</p>
                        <ul className="mt-2 list-inside list-disc space-y-1">
                            <li>{t("privacy.policy.pageTypeItem")}</li>
                            <li>{t("privacy.policy.featureUsageItem")}</li>
                            <li>{t("privacy.policy.failureItem")}</li>
                            <li>{t("privacy.policy.deviceItem")}</li>
                            <li>{t("privacy.policy.languageItem")}</li>
                            <li>{t("privacy.policy.referrerItem")}</li>
                            <li>{t("privacy.policy.signedInItem")}</li>
                            <li>{t("privacy.policy.deviceIdItem")}</li>
                        </ul>
                        <p className="mt-2">{t("privacy.policy.excludedData")}</p>
                    </PolicySection>

                    <PolicySection title={t("privacy.policy.storageHeading")}>
                        <p>{t("privacy.policy.sessionCookie")}</p>
                        <p className="mt-2">{t("privacy.policy.localStorage")}</p>
                        <p className="mt-2">{t("privacy.policy.usageStorage")}</p>
                    </PolicySection>

                    <PolicySection title={t("privacy.policy.contactHeading")}>
                        <p>
                            {tRich("privacy.policy.contact", {
                                contactLink: (chunks) => (
                                    <a
                                        key="contactLink"
                                        href="https://x.com/ramu_shogi"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light"
                                    >
                                        {chunks}
                                    </a>
                                ),
                            })}
                        </p>
                    </PolicySection>

                    <PolicySection title={t("privacy.policy.changesHeading")}>
                        <p>{t("privacy.policy.changes")}</p>
                    </PolicySection>
                </div>
            </PageContainer>
        </>
    );
}

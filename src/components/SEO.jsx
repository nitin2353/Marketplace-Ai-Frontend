
import { Helmet } from "react-helmet-async";

const SITE_URL = "https://ashonex.in";

const SEO = ({
    title,
    description,
    path = "/",
    image = `${SITE_URL}/logo-image.png`,
    keywords = [],
    type = "website"
}) => {
    const canonicalUrl = `${SITE_URL}${path}`;

    const organizationSchema = {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: "AshoNex",
        url: SITE_URL,
        logo: `${SITE_URL}/logo.png`
    };

    return (
        <Helmet>
            <title>{title}</title>

            <meta name="description" content={description} />
            <meta name="keywords" content={keywords.join(", ")} />
            <meta name="robots" content="index, follow" />
            <meta name="googlebot" content="index, follow" />

            <link rel="canonical" href={canonicalUrl} />

            {/* Open Graph */}
            <meta property="og:type" content={type} />
            <meta property="og:title" content={title} />
            <meta property="og:description" content={description} />
            <meta property="og:url" content={canonicalUrl} />
            <meta property="og:site_name" content="AshoNex" />
            <meta property="og:image" content={`${SITE_URL}${image}`} />

            {/* Twitter */}
            <meta name="twitter:card" content="summary_large_image" />
            <meta name="twitter:title" content={title} />
            <meta name="twitter:description" content={description} />
            <meta name="twitter:image" content={`${SITE_URL}${image}`} />

            {/* Structured Data */}
            <script type="application/ld+json">
                {JSON.stringify(organizationSchema)}
            </script>
        </Helmet>
    );
};

export default SEO;

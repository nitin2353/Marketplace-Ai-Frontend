import React from 'react'
import ProductDetailPage from './ProductDetailPage'
import SEO from '../../components/SEO'

const index = () => {
  return (
    <>
      <SEO
        title="AshoNex – Online Shopping in India | Shop Products at Best Prices"
        description="Discover smart online shopping with AshoNex. Explore trending products, electronics, fashion, home essentials and more at great prices. Shop online in India with AshoNex."
        path="/"
        keywords={[
          "online shopping",
          "online shopping India",
          "buy online India",
          "best online shopping website",
          "online shopping website India",
          "ecommerce shopping website",
          "buy products online",
          "shop online at best prices",
          "best deals online",
          "latest products online",
          "trending products online",
          "affordable products online",
          "online shopping offers",
          "discount shopping online",
          "best price online shopping",
          "electronics online shopping",
          "fashion shopping online",
          "home and kitchen products",
          "mobile accessories online",
          "lifestyle products online",
          "online marketplace India",
          "AI powered online shopping",
          "AshoNex",
          "AshoNex India",
          "AshoNex online shopping"
        ]}
      />
      <ProductDetailPage />
    </>
  )
}

export default index
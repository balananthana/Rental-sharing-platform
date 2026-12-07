require("dotenv").config();

const mongoose = require("mongoose");
const User = require("./models/User");
const Product = require("./models/Product");
const Category = require("./models/Category");
const crypto = require("crypto");

const listings = [
  ["Cloud Nine Modular Sofa", "Furniture", "Sofas", 45, "A beautifully maintained linen modular sofa with room for the whole family. Delivery available locally.", "photo-1555041469-a586c61ea9bc", 4.9],
  ["Arc Oak Lounge Chair", "Furniture", "Chairs", 18, "A sculptural oak lounge chair with a soft boucle cushion. A refined accent for any space.", "photo-1503602642458-232111445657", 4.8],
  ["Studio Pro Laptop", "Electronics", "Laptops", 32, "Lightweight 14-inch laptop for design, work, and study. Includes charger and protective sleeve.", "photo-1496181133206-80ce9b88a853", 4.9],
  ["Vintage Film Camera", "Electronics", "Cameras", 24, "A reliable 35mm film camera with a sharp 50mm lens. Great for a weekend of analog photography.", "photo-1516035069371-29a1b244cc32", 4.7],
  ["Evening in Siena Dress", "Fashion", "Dresses", 28, "An elegant occasion dress in a rich earthy tone. Professionally cleaned between every rental.", "photo-1539008835657-9e8e9680c956", 4.9],
  ["The Design of Everyday Things", "Books", "Novels", 4, "A gently used, well-kept design classic. Perfect for a thoughtful weekend read.", "photo-1544947950-fa07a98d237f", 4.8],
  ["Pro Match Tennis Racket", "Sports Equipment", "Rackets", 12, "A balanced graphite racket suited to intermediate and advanced players. Fresh overgrip included.", "photo-1622279457486-62dcc4a431d6", 4.7],
  ["Concert Ukulele", "Musical Instruments", "Guitars", 15, "A warm-toned concert ukulele, tuned and ready to play. Comes with a soft gig bag.", "photo-1510915361894-db8b60106cb1", 4.9],
  ["Sunlit City Studio", "Rooms & Properties", "Apartments", 85, "A bright, furnished city studio with a dedicated workspace and excellent transit connections.", "photo-1522708323590-d24dbb6b0267", 4.9],
  ["Golden Hour Tableware Set", "Event Supplies", "Decorations", 22, "An elegant table styling set for intimate celebrations. Includes 12 place settings and candle holders.", "photo-1511795409834-ef04bbd61622", 4.8],
];

const categoryCatalog = {
  Furniture: {
    subcategories: ["Sofas", "Chairs", "Tables", "Beds", "Storage", "Lighting"],
    image: "photo-1555041469-a586c61ea9bc",
    note: "A softer place to land",
    names: ["Linen Loveseat", "Walnut Coffee Table", "Reading Armchair", "Oak Dining Set", "Platform Bed Frame", "Woven Storage Bench", "Ceramic Table Lamp", "Compact Bookshelf"],
    photos: ["photo-1555041469-a586c61ea9bc", "photo-1499933374294-4584851497cc", "photo-1503602642458-232111445657", "photo-1616486338812-3dadae4b4ace", "photo-1505693416388-ac5ce068fe85", "photo-1593085260707-5377ba37f868", "photo-1507473885765-e6ed057f782c", "photo-1594620302200-9a762244a156"],
  },
  Electronics: {
    subcategories: ["Laptops", "Mobiles", "Headphones", "Cameras", "Speakers", "Gaming consoles"],
    image: "photo-1496181133206-80ce9b88a853",
    note: "For ideas in motion",
    names: ["Creator Laptop", "Compact Mirrorless Camera", "Wireless Studio Headphones", "Portable Bluetooth Speaker", "Handheld Game Console", "4K Projector", "Smartphone Gimbal", "Podcast Microphone Kit"],
    photos: ["photo-1496181133206-80ce9b88a853", "photo-1516035069371-29a1b244cc32", "photo-1506976785307-8732e854ad03", "photo-1608043152269-423dbba4e7e1", "photo-1606144042614-b2417e99c4e3", "photo-1478720568477-152d9b164e26", "photo-1511707171634-5f897ff02aa9", "photo-1590602847861-f357a9332bbc"],
  },
  Fashion: {
    subcategories: ["Dresses", "Tops", "T-shirts", "Pants", "Sarees", "Accessories"],
    image: "photo-1539008835657-9e8e9680c956",
    note: "A little something special",
    names: ["Midnight Occasion Dress", "Linen Summer Co-ord", "Tailored Evening Suit", "Silk Saree Set", "Statement Clutch", "Embroidered Jacket", "Classic Leather Tote", "Festive Anarkali"],
    photos: ["photo-1539008835657-9e8e9680c956", "photo-1483985988355-763728e1935b", "photo-1591047139829-d91aecb6caea", "photo-1610030469983-98e550d6193c", "photo-1584917865442-de89df76afd3", "photo-1551028719-00167b16eac5", "photo-1590874103328-eac38a683ce7", "photo-1583391733956-6c78276477e3"],
  },
  Books: {
    subcategories: ["Textbooks", "Novels", "Guides", "Comics", "Art books", "Cookbooks"],
    image: "photo-1544947950-fa07a98d237f",
    note: "Stories worth keeping",
    names: ["Illustrated World Atlas", "Modern Design Handbook", "Weekend Baking Collection", "Classic Mystery Set", "Graphic Novel Collection", "Photography Field Guide", "Gardening for Small Spaces", "Children's Storybook Bundle"],
    photos: ["photo-1544947950-fa07a98d237f", "photo-1512820790803-83ca734da794", "photo-1490645935967-10de6ba17061", "photo-1518709268805-4e9042af9f23", "photo-1612036782180-6f0b6cd846fe", "photo-1452587925148-ce544e77e70d", "photo-1416879595882-3373a0480b5b", "photo-1519682337058-a94d519337bc"],
  },
  "Sports Equipment": {
    subcategories: ["Bats", "Rackets", "Footballs", "Bicycles", "Fitness gear", "Camping gear"],
    image: "photo-1461896836934-ffe607ba8211",
    note: "Find your next stride",
    names: ["Carbon Road Bicycle", "Weekend Camping Tent", "Adjustable Dumbbell Set", "Pro Cricket Bat", "Football Training Kit", "Badminton Racket Pair", "Yoga and Pilates Bundle", "Hiking Backpack Set"],
    photos: ["photo-1485965120184-e220f721d03e", "photo-1478131143081-80f7f84ca84d", "photo-1583454110551-21f2fa2afe61", "photo-1531415074968-036ba1b575da", "photo-1579952363873-27f3bade9f55", "photo-1622279457486-62dcc4a431d6", "photo-1544367567-0f2fcb009e0b", "photo-1551632811-561732d1e306"],
  },
  "Musical Instruments": {
    subcategories: ["Guitars", "Keyboards", "Violins", "Drums", "Microphones", "Accessories"],
    image: "photo-1510915361894-db8b60106cb1",
    note: "Make a little music",
    names: ["Acoustic Guitar Bundle", "Digital Stage Keyboard", "Beginner Violin Set", "Electronic Drum Kit", "Studio Vocal Microphone", "Bass Guitar and Amp", "Portable MIDI Controller", "Ukulele Family Pack"],
    photos: ["photo-1510915361894-db8b60106cb1", "photo-1520523839897-bd0b52f945a0", "photo-1511379938547-c1f69419868d", "photo-1608043152269-423dbba4e7e1", "photo-1598488035139-bdbb2231ce04", "photo-1524368535928-5b5e00ddc76b", "photo-1598488035139-bdbb2231ce04", "photo-1510915361894-db8b60106cb1"],
  },
  "Rooms & Properties": {
    subcategories: ["Rooms", "Apartments", "Holiday homes", "Workspaces"],
    image: "photo-1522708323590-d24dbb6b0267",
    note: "Somewhere new to be",
    names: ["Quiet Garden Guest Room", "Central City Work Loft", "Coastal Weekend Apartment", "Sunlit Artist Studio", "Family Holiday Cottage", "Private Meeting Suite", "Mountain View Cabin", "Furnished Month-Long Stay"],
    photos: ["photo-1522708323590-d24dbb6b0267", "photo-1497366754035-f200968a6e72", "photo-1512917774080-9991f1c4c750", "photo-1497366811353-6870744d04b2", "photo-1449158743715-0a90ebb6d2d8", "photo-1497366216548-37526070297c", "photo-1449158743715-0a90ebb6d2d8", "photo-1600210492486-724fe5c67fb0"],
  },
  "Event Supplies": {
    subcategories: ["Decorations", "Projectors", "Chairs", "Sound systems", "Tableware", "Lighting"],
    image: "photo-1511795409834-ef04bbd61622",
    note: "Make moments together",
    names: ["Garden Party Decor Kit", "Portable Cinema Projector", "Banquet Chair Set", "Compact PA Speaker System", "Celebration Tableware Set", "Warm String Lighting Pack", "Photo Booth Backdrop", "Outdoor Event Canopy"],
    photos: ["photo-1511795409834-ef04bbd61622", "photo-1478720568477-152d9b164e26", "photo-1519167758481-83f550bb49b3", "photo-1608043152269-423dbba4e7e1", "photo-1519225421980-715cb0215aed", "photo-1519608487953-e999c86e7455", "photo-1511578314322-379afb476865", "photo-1519167758481-83f550bb49b3"],
  },
  "Home Appliances": {
    subcategories: ["Coffee makers", "Vacuum cleaners", "Air purifiers", "Washers", "Refrigerators", "Kitchen appliances"],
    image: "photo-1556911220-e15b29be8c8f",
    note: "Everyday, made easier",
    names: ["Barista Espresso Machine", "Cordless Stick Vacuum", "Quiet Room Air Purifier", "Portable Washing Machine", "Mini Fridge for Studio Living", "Stand Mixer and Baking Set", "Induction Cooktop Bundle", "Smart Air Fryer"],
    photos: ["photo-1556911220-e15b29be8c8f", "photo-1558317374-067fb5f30001", "photo-1585771724684-38269d6639fd", "photo-1626806787461-102c1bfaaea1", "photo-1584568694244-14fbdf83bd30", "photo-1556911220-e15b29be8c8f", "photo-1626806787461-102c1bfaaea1", "photo-1584568694244-14fbdf83bd30"],
  },
};

async function seed() {
  if (!process.env.MONGODB_URI) throw new Error("Set MONGODB_URI in your .env file before seeding.");
  await mongoose.connect(process.env.MONGODB_URI);
  for (const [name, category] of Object.entries(categoryCatalog)) {
    await Category.updateOne(
      { name },
      {
        $setOnInsert: {
          name,
          subcategories: category.subcategories,
          image: `https://images.unsplash.com/${category.image}?auto=format&fit=crop&w=700&q=80`,
          note: category.note,
          isActive: true,
        },
      },
      { upsert: true },
    );
  }
  let owner = await User.findOne({ email: "hello@rentique.local" });
  if (!owner) {
    const salt = crypto.randomBytes(16).toString("hex");
    const passwordHash = await new Promise((resolve, reject) => {
      crypto.scrypt(crypto.randomBytes(32).toString("hex"), salt, 64, (err, key) => err ? reject(err) : resolve(key.toString("hex")));
    });
    owner = await User.create({ name: "RENTIQUE Studio", email: "hello@rentique.local", salt, passwordHash });
  }
  let created = 0;
  for (const [name, category, subcategory, pricePerDay, description, photo, rating] of listings) {
    const exists = await Product.exists({ name, owner: owner._id });
    if (!exists) {
      await Product.create({
        name, category, subcategory, pricePerDay, description, rating, owner: owner._id,
        image: `https://images.unsplash.com/${photo}?auto=format&fit=crop&w=1000&q=85`,
      });
      created += 1;
    }
  }
  for (const [categoryName, category] of Object.entries(categoryCatalog)) {
    const savedCategory = await Category.findOne({ name: categoryName }).select("subcategories isActive").lean();
    if (!savedCategory?.isActive) continue;
    const subcategories = savedCategory.subcategories?.length ? savedCategory.subcategories : category.subcategories;
    let activeCount = await Product.countDocuments({ category: categoryName, isActive: true, available: true });
    for (let index = 0; index < category.names.length && activeCount < 8; index += 1) {
      const name = category.names[index];
      if (await Product.exists({ name, category: categoryName })) continue;
      const photo = category.photos[index];
      await Product.create({
        name,
        category: categoryName,
        subcategory: subcategories[index % subcategories.length],
        pricePerDay: 8 + ((index * 7 + categoryName.length) % 70),
        description: `${name} is carefully maintained, ready to use, and available for a flexible short-term rental. A convenient way to enjoy what you need without buying it.`,
        rating: 4.7 + (index % 4) / 10,
        owner: owner._id,
        image: `https://images.unsplash.com/${photo}?auto=format&fit=crop&w=1000&q=85`,
      });
      activeCount += 1;
      created += 1;
    }
  }
  const imageRepairs = [
    { broken: "photo-1593078166034-9f7d8c6b1b31", replacement: "photo-1608043152269-423dbba4e7e1", names: ["Electronic Drum Kit", "Compact PA Speaker System"] },
    { broken: "photo-1594385208974-2e75f8d7e3ab", replacement: "photo-1556911220-e15b29be8c8f", names: ["Stand Mixer and Baking Set"] },
    { broken: "photo-1585515656973-5c0cae0f10f1", replacement: "photo-1626806787461-102c1bfaaea1", names: ["Induction Cooktop Bundle", "Smart Air Fryer"] },
  ];
  for (const repair of imageRepairs) {
    await Product.updateMany(
      { owner: owner._id, name: { $in: repair.names }, image: { $regex: repair.broken } },
      { $set: { image: `https://images.unsplash.com/${repair.replacement}?auto=format&fit=crop&w=1000&q=85` } },
    );
  }
  const imageCorrections = [
    ["Arc Oak Lounge Chair", "photo-1617364852223-75f57e78dc96"],
    ["Linen Loveseat", "photo-1484101403633-562f891dc89a"],
    ["Classic Mystery Set", "photo-1505063366573-38928ae5567e"],
    ["Gardening for Small Spaces", "photo-1775330179751-b2928883b51e"],
    ["Illustrated World Atlas", "photo-1723306743407-cb6ac8f19941"],
    ["Photography Field Guide", "photo-1777723870087-7e09214a7fdd"],
    ["The Design of Everyday Things", "photo-1519682337058-a94d519337bc"],
    ["Weekend Baking Collection", "photo-1769987935921-ae3e9ebca21b"],
    ["Creator Laptop", "photo-1541807084-5c52b6b3adef"],
    ["Compact Mirrorless Camera", "photo-1505739998589-00fc191ce01d"],
    ["Wireless Studio Headphones", "photo-1505740420928-5e560c06d30e"],
    ["4K Projector", "photo-1535016120720-40c646be5580"],
    ["Midnight Occasion Dress", "photo-1595777457583-95e059d581b8"],
    ["Tailored Evening Suit", "photo-1617137968427-85924c800a22"],
    ["Badminton Racket Pair", "photo-1785449742068-6b329a8874cd"],
    ["Pro Match Tennis Racket", "photo-1622163642998-1ea32b0bbc67"],
    ["Bass Guitar and Amp", "photo-1543060749-aa3f115aad09"],
    ["Beginner Violin Set", "photo-1612225330812-01a9c6b355ec"],
    ["Concert Ukulele", "photo-1556449895-a33c9dba33dd"],
    ["Electronic Drum Kit", "photo-1605438581693-6fd027bb190e"],
    ["Portable MIDI Controller", "photo-1522870389523-7e83c0065eaf"],
    ["Studio Vocal Microphone", "photo-1478737270239-2f02b77fc618"],
    ["Mountain View Cabin", "photo-1795945841423-ae40e7d727e1"],
    ["Quiet Garden Guest Room", "photo-1765547090903-348b711f0eee"],
    ["Compact PA Speaker System", "photo-1561314105-e6ac04c2984a"],
    ["Garden Party Decor Kit", "photo-1701566082955-080fc537dcf3"],
    ["Golden Hour Tableware Set", "photo-1562050344-f7ad946cee35"],
    ["Photo Booth Backdrop", "photo-1762709117928-b3662d515832"],
    ["Portable Cinema Projector", "photo-1528395874238-34ebe249b3f2"],
    ["Warm String Lighting Pack", "photo-1505771215590-c5fa0aec29b8"],
    ["Outdoor Event Canopy", "photo-1695393386569-cf141ff2c552"],
    ["Barista Espresso Machine", "photo-1475296204602-08d15839e95f"],
    ["Cordless Stick Vacuum", "photo-1746645297698-306ef29852ca"],
    ["Induction Cooktop Bundle", "photo-1722764386949-68927cb04eb5"],
    ["Mini Fridge for Studio Living", "photo-1540961403310-79825242906e"],
    ["Portable Washing Machine", "photo-1626806819282-2c1dc01a5e0c"],
    ["Quiet Room Air Purifier", "photo-1730299789489-b55bf96b22bf"],
    ["Smart Air Fryer", "photo-1774074645537-f72f70d40d12"],
    ["Stand Mixer and Baking Set", "photo-1547091267-6b2be403a763"],
  ];
  for (const [name, photo] of imageCorrections) {
    await Product.updateOne(
      { owner: owner._id, name },
      { $set: { image: `https://images.unsplash.com/${photo}?auto=format&fit=crop&w=1000&q=85` } },
    );
  }
  await Product.updateOne(
    { name: "premium 3-seater sofa", image: { $in: ["", null] } },
    { $set: { image: "https://images.unsplash.com/photo-1698936061086-2bf99c7b9fc5?auto=format&fit=crop&w=1000&q=85" } },
  );
  console.log(`Seed complete: ${created} new listings added. Seeded account is not a login account.`);
  await mongoose.disconnect();
}

seed().catch(async (error) => {
  console.error("Seed failed:", error.message);
  await mongoose.disconnect().catch(() => {});
  process.exitCode = 1;
});

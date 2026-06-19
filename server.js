const path = require("path");
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
require("dotenv").config();

const MONGO_URL = process.env.MONGO_URL || "mongodb://127.0.0.1:27017/smart-iot";
const JWT_SECRET = process.env.JWT_SECRET || "supersecret";

global.JWT_SECRET = JWT_SECRET;

const authRoutes = require("./routes/auth");
const deviceRoutes = require("./routes/device");
const notifyRoutes = require("./routes/notify");
const channelsRoutes = require("./routes/channels");
const projectsRoutes = require("./routes/projects");
const analyticsRoutes = require("./routes/analytics");

const app = express();

// Rate limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // limit each IP to 100 requests per windowMs
    message: "Too many requests from this IP, please try again later."
});
app.use(limiter);

app.use(express.json());
app.use(cors());

const frontendPath = path.join(__dirname, "..", "frontend");
app.use(express.static(frontendPath));

app.use("/auth", authRoutes);
app.use("/device", deviceRoutes);
app.use("/notify", notifyRoutes);
app.use("/channels", channelsRoutes);
app.use("/projects", projectsRoutes);
app.use("/analytics", analyticsRoutes);

app.get('/', (req, res) => {
    res.sendFile(path.join(frontendPath, 'index.html'));
});

mongoose.connect(MONGO_URL)
.then(()=>console.log("MongoDB Connected"))
.catch(err=>console.log("MongoDB Connection Error:", err.message));

const PORT = process.env.PORT || 5000;
app.listen(PORT, ()=>console.log(`Server running on port ${PORT}`));
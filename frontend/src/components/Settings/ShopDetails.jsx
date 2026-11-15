import { useEffect, useState } from "react";
import { useShopDetails } from "../../context/ShopDetailsContext";

const ShopDetails = () => {
  const { saveShopDetails } = useShopDetails();
  const [form, setForm] = useState({
    shop_name: "",
    owner_name: "",
    phone: "",
    address: "",
    gst_number: "",
    dl_number: "",
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ type: "", text: "" });

  useEffect(() => {
    const fetchShopDetails = async () => {
      try {
        if (!window?.api?.getSettings) {
          console.warn('[ShopDetails] window.api.getSettings not available');
          setLoading(false);
          return;
        }

        const response = await window.api.getSettings();
        console.log('[ShopDetails] getSettings response:', response);

        if (response && response.success !== false && response.data) {
          const shopData = {
            shop_name: response.data.shop_name || "",
            owner_name: response.data.owner_name || "",
            phone: response.data.phone || "",
            address: response.data.address || "",
            gst_number: response.data.gst_number || "",
            dl_number: response.data.dl_number || "",
          };
          setForm(shopData);
        }
      } catch (err) {
        console.log("[ShopDetails] No existing shop profile, starting fresh", err);
      } finally {
        setLoading(false);
      }
    };

    fetchShopDetails();
  }, []);

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMessage({ type: "", text: "" });

    try {
      const payload = {
        shop_name: form.shop_name,
        owner_name: form.owner_name,
        phone: form.phone,
        address: form.address,
        gst_number: form.gst_number,
        dl_number: form.dl_number,
      };

      const updatedData = await saveShopDetails(payload);
      setForm(updatedData);

      // Show success message
      setMessage({
        type: "success",
        text: "Shop details saved successfully!",
      });

      // Clear message after 3 seconds
      setTimeout(() => {
        setMessage({ type: "", text: "" });
      }, 3000);
    } catch (error) {
      const errorMsg =
        error.message ||
        "Failed to save shop details";

      setMessage({
        type: "error",
        text: `Error: ${errorMsg}`,
      });

      console.error("[ShopDetails] Save error:", error);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <p>Loading shop details...</p>;

  return (
    <div className="card space-y-4">
      <h3 className="text-xl font-semibold">Shop / Owner Details</h3>

      {message.text && (
        <div
          className={`p-3 rounded text-sm ${
            message.type === "success"
              ? "bg-green-100 text-green-800 border border-green-300"
              : "bg-red-100 text-red-800 border border-red-300"
          }`}
        >
          {message.text}
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <input
          className="input"
          name="shop_name"
          placeholder="Shop Name"
          value={form.shop_name}
          onChange={handleChange}
        />

        <input
          className="input"
          name="owner_name"
          placeholder="Owner Name"
          value={form.owner_name}
          onChange={handleChange}
        />

        <input
          className="input"
          name="phone"
          placeholder="Phone Number"
          value={form.phone}
          onChange={handleChange}
        />

        <textarea
          className="input"
          name="address"
          placeholder="Shop Address"
          value={form.address}
          onChange={handleChange}
        />

        <input
          className="input"
          name="gst_number"
          placeholder="GST Number (optional)"
          value={form.gst_number}
          onChange={handleChange}
        />

        <input
          className="input"
          name="dl_number"
          placeholder="Drug License Number (optional)"
          value={form.dl_number}
          onChange={handleChange}
        />

        <button className="btn-primary" disabled={saving}>
          {saving ? "Saving..." : "Save Changes"}
        </button>
      </form>
    </div>
  );
};

export default ShopDetails;
